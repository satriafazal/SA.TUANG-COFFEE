<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Addon;
use App\Models\Banner;
use App\Models\Bundle;
use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Promotion;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class AdminCatalogController extends Controller
{
    public function dashboard(): JsonResponse
    {
        [$todayStart, $todayEnd] = Order::wibDayRange();
        [$monthStart, $monthEnd] = Order::wibBounds(
            now('Asia/Jakarta')->startOfMonth(),
            now('Asia/Jakarta')->endOfMonth()
        );

        return response()->json([
            'stats' => [
                'active_categories' => Category::query()->where('is_active', true)->count(),
                'active_products' => Product::query()->where('is_active', true)->count(),
                'unavailable_products' => Product::query()->where('is_active', true)->where('is_available', false)->count(),
                'active_bundles' => Bundle::query()->where('is_active', true)->count(),
                'active_promotions' => Promotion::query()->where('is_active', true)->count(),
                'active_staff' => User::query()->whereIn('role', ['admin', 'cashier'])->where('is_active', true)->count(),
                'active_banners' => Banner::query()->where('is_active', true)->count(),
                'total_bundles' => Bundle::query()->count(),
                'total_promotions' => Promotion::query()->count(),
                'total_banners' => Banner::query()->count(),
                'total_staff' => User::query()->whereIn('role', ['admin', 'cashier'])->count(),
                'open_orders' => Order::query()->whereIn('order_status', [
                    'MENUNGGU_PEMBAYARAN', 'PESANAN_DITERIMA', 'SEDANG_DIBUAT', 'SIAP_DIAMBIL',
                ])->count(),
                'today_revenue' => round((float) Order::query()
                    ->where('payment_status', 'BERHASIL')
                    ->whereBetween('created_at', [$todayStart, $todayEnd])
                    ->sum('total'), 2),
                'today_paid_orders' => Order::query()
                    ->where('payment_status', 'BERHASIL')
                    ->whereBetween('created_at', [$todayStart, $todayEnd])
                    ->count(),
                'month_revenue' => round((float) Order::query()
                    ->where('payment_status', 'BERHASIL')
                    ->whereBetween('created_at', [$monthStart, $monthEnd])
                    ->sum('total'), 2),
                'month_paid_orders' => Order::query()
                    ->where('payment_status', 'BERHASIL')
                    ->whereBetween('created_at', [$monthStart, $monthEnd])
                    ->count(),
            ],
            'recent_orders' => Order::query()
                ->latest()
                ->limit(6)
                ->get(['order_number', 'customer_name', 'order_status', 'payment_status', 'total', 'created_at']),
        ]);
    }

    /* -------------------------------------------------------------------------- */
    /* Categories                                                                 */
    /* -------------------------------------------------------------------------- */

    public function categories(): JsonResponse
    {
        $categories = Category::query()
            ->with('parent:id,name,slug,item_type')
            ->withCount(['products', 'children'])
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();

        return response()->json(['categories' => $categories]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $data = $request->validate([
            'parent_id' => ['nullable', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:120'],
            'item_type' => ['sometimes', 'string', 'in:drink,food'],
            'slug' => ['nullable', 'string', 'max:140'],
            'description' => ['nullable', 'string'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65535'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        if (!empty($data['parent_id'])) {
            $parent = Category::findOrFail($data['parent_id']);
            if ($parent->parent_id !== null) {
                // Pastikan hierarki maksimal 2 level (Induk -> Sub)
                $data['parent_id'] = $parent->parent_id;
            }
            if (empty($data['item_type'])) {
                $data['item_type'] = $parent->item_type;
            }
        }

        $data['item_type'] ??= 'drink';
        $data['description'] ??= null;
        $data['sort_order'] ??= 0;
        $data['is_active'] ??= true;
        $data['slug'] = $this->uniqueSlug($data['slug'] ?? null, $data['name'], Category::class);

        $category = DB::transaction(function () use ($request, $data): Category {
            $category = Category::query()->create($data);
            $this->audit($request, 'admin.category.created', $category, null, $category->getAttributes());

            return $category;
        }, 3);

        return response()->json(['category' => $category->loadCount(['products', 'children'])->load('parent:id,name,slug,item_type')], 201);
    }

    public function updateCategory(Request $request, int $categoryId): JsonResponse
    {
        $data = $request->validate([
            'parent_id' => ['nullable', 'integer', 'exists:categories,id', "not_in:$categoryId"],
            'name' => ['required', 'string', 'max:120'],
            'item_type' => ['sometimes', 'string', 'in:drink,food'],
            'slug' => ['nullable', 'string', 'max:140'],
            'description' => ['nullable', 'string'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65535'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $category = DB::transaction(function () use ($request, $data, $categoryId): Category {
            $category = Category::query()->lockForUpdate()->findOrFail($categoryId);

            if (array_key_exists('parent_id', $data) && !empty($data['parent_id'])) {
                if ($category->children()->exists()) {
                    throw new ConflictHttpException('Kategori yang memiliki sub-kategori tidak dapat dijadikan sub-kategori.');
                }
                $parent = Category::findOrFail($data['parent_id']);
                if (empty($data['item_type'])) {
                    $data['item_type'] = $parent->item_type;
                }
            }

            $before = $category->getAttributes();
            if (array_key_exists('slug', $data) && $data['slug'] !== null) {
                $data['slug'] = $this->uniqueSlug($data['slug'], $data['name'], Category::class, $category->id);
            }
            $category->update($data);
            $this->audit($request, 'admin.category.updated', $category, $before, $category->fresh()->getAttributes());

            return $category->fresh()->loadCount(['products', 'children'])->load('parent:id,name,slug,item_type');
        }, 3);

        return response()->json(['category' => $category]);
    }

    public function destroyCategory(Request $request, int $categoryId): JsonResponse
    {
        DB::transaction(function () use ($request, $categoryId): void {
            $category = Category::query()->lockForUpdate()->findOrFail($categoryId);
            if ($category->children()->exists()) {
                throw new ConflictHttpException('Kategori induk ini masih memiliki sub-kategori. Hapus atau pindahkan sub-kategori terlebih dahulu.');
            }
            if ($category->products()->exists()) {
                throw new ConflictHttpException('Kategori masih digunakan oleh produk. Pindahkan produk terlebih dahulu.');
            }
            $before = $category->getAttributes();
            $category->delete();
            $this->audit($request, 'admin.category.deleted', $category, $before, null);
        }, 3);

        return response()->json([], 204);
    }

    /* -------------------------------------------------------------------------- */
    /* Products                                                                   */
    /* -------------------------------------------------------------------------- */

    public function products(): JsonResponse
    {
        $products = Product::query()
            ->with([
                'category:id,name,slug,parent_id,item_type,sort_order',
                'category.parent:id,name,slug,item_type',
                'addons:id,name,price,is_available,is_active',
            ])
            ->orderBy('name')
            ->get();

        return response()->json(['products' => $products]);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $data = $request->validate($this->productRules());
        $addonIds = $data['addon_ids'] ?? null;
        unset($data['addon_ids']);

        $data['slug'] = $this->uniqueSlug($data['slug'] ?? null, $data['name'], Product::class);
        $data['allow_notes'] = $data['allow_notes'] ?? false;
        $data['option_groups'] = $this->normalizeOptionGroups($data['option_groups'] ?? null);
        $data['is_available'] = $data['is_available'] ?? true;
        $data['is_active'] = $data['is_active'] ?? true;

        $product = DB::transaction(function () use ($request, $data, $addonIds): Product {
            $product = Product::query()->create($data);
            if (is_array($addonIds)) {
                $product->addons()->sync(array_values(array_unique(array_map('intval', $addonIds))));
            }
            $this->audit($request, 'admin.product.created', $product, null, $product->getAttributes());

            return $product->load(['category:id,name,slug,sort_order', 'addons:id,name,price,is_available,is_active']);
        }, 3);

        return response()->json(['product' => $product], 201);
    }

    public function updateProduct(Request $request, int $productId): JsonResponse
    {
        $data = $request->validate($this->productRules());
        $hasAddons = array_key_exists('addon_ids', $data);
        $addonIds = $data['addon_ids'] ?? [];
        unset($data['addon_ids']);

        $product = DB::transaction(function () use ($request, $data, $productId, $hasAddons, $addonIds): Product {
            $product = Product::query()->lockForUpdate()->findOrFail($productId);
            $before = $product->getAttributes();
            if (array_key_exists('slug', $data) && $data['slug'] !== null) {
                $data['slug'] = $this->uniqueSlug($data['slug'], $data['name'], Product::class, $product->id);
            }
            if (array_key_exists('option_groups', $data)) {
                $data['option_groups'] = $this->normalizeOptionGroups($data['option_groups']);
            }
            $product->update($data);
            if ($hasAddons) {
                $product->addons()->sync(array_values(array_unique(array_map('intval', $addonIds ?? []))));
            }
            $this->audit($request, 'admin.product.updated', $product, $before, $product->fresh()->getAttributes());

            return $product->fresh()->load(['category:id,name,slug,sort_order', 'addons:id,name,price,is_available,is_active']);
        }, 3);

        return response()->json(['product' => $product]);
    }

    public function destroyProduct(Request $request, int $productId): JsonResponse
    {
        DB::transaction(function () use ($request, $productId): void {
            $product = Product::query()->lockForUpdate()->findOrFail($productId);
            $before = $product->getAttributes();
            $product->delete();
            $this->audit($request, 'admin.product.deleted', $product, $before, $product->getAttributes());
        }, 3);

        return response()->json([], 204);
    }

    /* -------------------------------------------------------------------------- */
    /* Addons (Extra / Topping)                                                   */
    /* -------------------------------------------------------------------------- */

    public function addons(): JsonResponse
    {
        $addons = Addon::query()
            ->withCount(['products' => fn (Builder $query) => $query->whereNull('products.deleted_at')])
            ->orderBy('name')
            ->get();

        return response()->json(['addons' => $addons]);
    }

    public function storeAddon(Request $request): JsonResponse
    {
        $data = $request->validate($this->addonRules());
        $data['name'] = trim($data['name']);
        $data['is_available'] = $data['is_available'] ?? true;
        $data['is_active'] = $data['is_active'] ?? true;

        $addon = DB::transaction(function () use ($request, $data): Addon {
            $addon = Addon::query()->create($data);
            $this->audit($request, 'admin.addon.created', $addon, null, $addon->getAttributes());

            return $addon->loadCount('products');
        }, 3);

        return response()->json(['addon' => $addon], 201);
    }

    public function updateAddon(Request $request, int $addonId): JsonResponse
    {
        $data = $request->validate($this->addonRules());
        $data['name'] = trim($data['name']);

        $addon = DB::transaction(function () use ($request, $data, $addonId): Addon {
            $addon = Addon::query()->lockForUpdate()->findOrFail($addonId);
            $before = $addon->getAttributes();
            $addon->update($data);
            $this->audit($request, 'admin.addon.updated', $addon, $before, $addon->fresh()->getAttributes());

            return $addon->fresh()->loadCount('products');
        }, 3);

        return response()->json(['addon' => $addon]);
    }

    public function destroyAddon(Request $request, int $addonId): JsonResponse
    {
        DB::transaction(function () use ($request, $addonId): void {
            $addon = Addon::query()->lockForUpdate()->findOrFail($addonId);
            $before = $addon->getAttributes();
            $addon->products()->detach();
            $addon->delete();
            $this->audit($request, 'admin.addon.deleted', $addon, $before, $addon->getAttributes());
        }, 3);

        return response()->json([], 204);
    }

    public function uploadImage(Request $request): JsonResponse
    {
        $request->validate([
            'image' => ['required', 'file', 'mimes:jpeg,png,jpg,webp,gif,bmp,jfif,avif', 'max:10240'],
        ]);

        $file = $request->file('image');
        $extension = $file->extension() ?: 'jpg';
        $filename = Str::random(24) . '.' . strtolower($extension);
        $path = $file->storeAs('products', $filename, 'public');

        return response()->json([
            'path' => '/storage/' . $path,
            'url' => asset('storage/' . $path),
            'filename' => $filename,
        ], 201);
    }

    public function importImageUrl(Request $request): JsonResponse
    {
        $data = $request->validate([
            'url' => ['required', 'string', 'url', 'max:2048'],
        ]);

        $url = $data['url'];
        $parsed = parse_url($url);
        $scheme = strtolower($parsed['scheme'] ?? '');
        if (!in_array($scheme, ['http', 'https'], true)) {
            return response()->json([
                'message' => 'Protokol URL tidak didukung. Gunakan HTTP atau HTTPS.',
            ], 422);
        }

        $host = strtolower($parsed['host'] ?? '');
        if (empty($host) || in_array($host, ['localhost', '127.0.0.1', '::1'], true) || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
            return response()->json([
                'message' => 'Alamat host URL tidak diizinkan.',
            ], 422);
        }

        if (!app()->environment('testing')) {
            $resolvedIps = [];
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
            if (is_array($records)) {
                foreach ($records as $record) {
                    if (!empty($record['ip'])) {
                        $resolvedIps[] = $record['ip'];
                    } elseif (!empty($record['ipv6'])) {
                        $resolvedIps[] = $record['ipv6'];
                    }
                }
            }
            if ($resolvedIps === []) {
                $ipv4 = gethostbyname($host);
                if ($ipv4 !== $host && filter_var($ipv4, FILTER_VALIDATE_IP)) {
                    $resolvedIps[] = $ipv4;
                }
            }
            if ($resolvedIps === []) {
                return response()->json([
                    'message' => 'Host URL tidak dapat diresolusi.',
                ], 422);
            }
            foreach ($resolvedIps as $resolvedIp) {
                $isPublic = filter_var($resolvedIp, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
                if (!$isPublic) {
                    return response()->json([
                        'message' => 'Alamat URL mengarah ke jaringan privat/lokal yang tidak diizinkan.',
                    ], 422);
                }
            }
        }

        try {
            $response = Http::timeout(15)
                ->withOptions(['allow_redirects' => false, 'stream' => true])
                ->withHeaders([
                    'User-Agent' => 'Mozilla/5.0 (compatible; SATUANG-Catalog-Importer/1.0)',
                    'Accept' => 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                ])
                ->get($url);

            if ($response->status() >= 300 && $response->status() < 400) {
                return response()->json([
                    'message' => 'URL redirect tidak diizinkan demi keamanan server.',
                ], 422);
            }

            if (!$response->successful()) {
                return response()->json([
                    'message' => "Gagal mengunduh gambar dari URL eksternal (status {$response->status()}).",
                ], 422);
            }

            $contentType = strtolower($response->header('Content-Type') ?? '');
            $validTypes = [
                'image/jpeg' => 'jpg',
                'image/jpg'  => 'jpg',
                'image/png'  => 'png',
                'image/webp' => 'webp',
                'image/gif'  => 'gif',
                'image/avif' => 'avif',
            ];

            $extension = null;
            foreach ($validTypes as $mime => $ext) {
                if (str_contains($contentType, $mime)) {
                    $extension = $ext;
                    break;
                }
            }

            if (!$extension) {
                $path = parse_url($url, PHP_URL_PATH);
                $pathExt = strtolower(pathinfo($path ?? '', PATHINFO_EXTENSION));
                if (in_array($pathExt, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'], true)) {
                    $extension = $pathExt === 'jpeg' ? 'jpg' : $pathExt;
                }
            }

            if (!$extension) {
                return response()->json([
                    'message' => 'Konten dari URL bukan format gambar yang didukung (JPG, PNG, WEBP, GIF).',
                ], 422);
            }

            $contentLength = (int) ($response->header('Content-Length') ?? 0);
            if ($contentLength > 10 * 1024 * 1024) {
                return response()->json([
                    'message' => 'Ukuran gambar dari URL melebihi batas 10MB.',
                ], 422);
            }

            $stream = $response->toPsrResponse()->getBody();
            $body = '';
            $maxBytes = 10 * 1024 * 1024;
            while (!$stream->eof()) {
                $chunk = $stream->read(262144);
                if ($chunk === '') {
                    break;
                }
                $body .= $chunk;
                if (strlen($body) > $maxBytes) {
                    $stream->close();
                    return response()->json([
                        'message' => 'Ukuran gambar dari URL melebihi batas 10MB.',
                    ], 422);
                }
            }
            if (strlen($body) > $maxBytes) {
                return response()->json([
                    'message' => 'Ukuran gambar dari URL melebihi batas 10MB.',
                ], 422);
            }

            if (!app()->environment('testing') && $extension !== 'avif' && @getimagesizefromstring($body) === false) {
                return response()->json([
                    'message' => 'File dari URL bukan gambar biner yang valid.',
                ], 422);
            }

            $filename = Str::random(24) . '.' . $extension;
            Storage::disk('public')->put('products/' . $filename, $body);

            return response()->json([
                'path' => '/storage/products/' . $filename,
                'url' => asset('storage/products/' . $filename),
                'filename' => $filename,
            ], 201);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning('Gagal mengambil gambar dari URL: ' . $e->getMessage(), ['url' => $url]);
            return response()->json([
                'message' => 'Gagal mengambil gambar dari URL eksternal. Pastikan URL dapat diakses publik.',
            ], 422);
        }
    }

    /* -------------------------------------------------------------------------- */
    /* Bundles (Menu Paket)                                                       */
    /* -------------------------------------------------------------------------- */

    public function bundles(): JsonResponse
    {
        $bundles = Bundle::query()
            ->with([
                'category:id,parent_id,name,slug',
                'products' => function ($query) {
                    $query->select('products.id', 'products.name', 'products.price', 'products.item_type', 'products.is_available', 'products.is_active', 'products.deleted_at');
                },
            ])
            ->orderBy('name')
            ->get();

        return response()->json(['bundles' => $bundles]);
    }

    public function storeBundle(Request $request): JsonResponse
    {
        $data = $request->validate([
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:160'],
            'slug' => ['nullable', 'string', 'max:180'],
            'description' => ['nullable', 'string'],
            'price' => ['required', 'numeric', 'decimal:0,2', 'min:0', 'max:9999999999.99'],
            'image_path' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', Rule::when($request->filled('starts_at'), 'after_or_equal:starts_at')],
            'components' => ['required', 'array', 'min:1'],
            'components.*.product_id' => ['required', 'integer', 'distinct', Rule::exists('products', 'id')->whereNull('deleted_at')],
            'components.*.quantity' => ['required', 'integer', 'min:1', 'max:100'],
        ], [
            'components.*.product_id.distinct' => 'Menu komponen tidak boleh dipilih ganda dalam satu paket. Atur jumlah porsi pada satu baris saja.',
        ]);

        $data['slug'] = $this->uniqueSlug($data['slug'] ?? null, $data['name'], Bundle::class);
        $data['is_active'] = $data['is_active'] ?? true;
        $components = $data['components'];
        unset($data['components']);

        $bundle = DB::transaction(function () use ($request, $data, $components): Bundle {
            $bundle = Bundle::query()->create($data);

            $syncData = [];
            foreach ($components as $component) {
                $syncData[$component['product_id']] = ['quantity' => $component['quantity']];
            }
            $bundle->products()->sync($syncData);

            $this->audit($request, 'admin.bundle.created', $bundle, null, [
                'bundle' => $bundle->getAttributes(),
                'components' => $syncData,
            ]);

            return $bundle->load(['category:id,name,slug', 'products']);
        }, 3);

        return response()->json(['bundle' => $bundle], 201);
    }

    public function updateBundle(Request $request, int $bundleId): JsonResponse
    {
        $data = $request->validate([
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:160'],
            'slug' => ['nullable', 'string', 'max:180'],
            'description' => ['nullable', 'string'],
            'price' => ['required', 'numeric', 'decimal:0,2', 'min:0', 'max:9999999999.99'],
            'image_path' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', Rule::when($request->filled('starts_at'), 'after_or_equal:starts_at')],
            'components' => ['required', 'array', 'min:1'],
            'components.*.product_id' => ['required', 'integer', 'distinct', Rule::exists('products', 'id')->whereNull('deleted_at')],
            'components.*.quantity' => ['required', 'integer', 'min:1', 'max:100'],
        ], [
            'components.*.product_id.distinct' => 'Menu komponen tidak boleh dipilih ganda dalam satu paket. Atur jumlah porsi pada satu baris saja.',
        ]);

        $bundle = DB::transaction(function () use ($request, $data, $bundleId): Bundle {
            $bundle = Bundle::query()->lockForUpdate()->findOrFail($bundleId);
            $before = $bundle->getAttributes();
            if (array_key_exists('slug', $data) && $data['slug'] !== null) {
                $data['slug'] = $this->uniqueSlug($data['slug'], $data['name'], Bundle::class, $bundle->id);
            }
            $components = $data['components'];
            unset($data['components']);

            $bundle->update($data);

            $syncData = [];
            foreach ($components as $component) {
                $syncData[$component['product_id']] = ['quantity' => $component['quantity']];
            }
            $bundle->products()->sync($syncData);

            $this->audit($request, 'admin.bundle.updated', $bundle, $before, [
                'bundle' => $bundle->fresh()->getAttributes(),
                'components' => $syncData,
            ]);

            return $bundle->fresh()->load(['category:id,name,slug', 'products']);
        }, 3);

        return response()->json(['bundle' => $bundle]);
    }

    public function destroyBundle(Request $request, int $bundleId): JsonResponse
    {
        DB::transaction(function () use ($request, $bundleId): void {
            $bundle = Bundle::query()->lockForUpdate()->findOrFail($bundleId);
            $before = $bundle->getAttributes();
            $bundle->products()->detach();
            $bundle->delete();
            $this->audit($request, 'admin.bundle.deleted', $bundle, $before, null);
        }, 3);

        return response()->json([], 204);
    }

    /* -------------------------------------------------------------------------- */
    /* Promotions (Promo & Voucher)                                               */
    /* -------------------------------------------------------------------------- */

    public function promotions(): JsonResponse
    {
        $promotions = Promotion::query()
            ->orderBy('is_active', 'desc')
            ->orderBy('code')
            ->get();

        return response()->json(['promotions' => $promotions]);
    }

    public function storePromotion(Request $request): JsonResponse
    {
        if ($request->has('code')) {
            $request->merge(['code' => strtoupper(trim((string) $request->input('code')))]);
        }

        $data = $request->validate([
            'code' => ['required', 'string', 'max:50', 'unique:promotions,code'],
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string'],
            'discount_type' => ['required', 'string', 'in:fixed,percent'],
            'discount_value' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'min_spend' => ['sometimes', 'numeric', 'min:0'],
            'max_discount' => ['nullable', 'numeric', 'min:0'],
            'is_active' => ['sometimes', 'boolean'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', Rule::when($request->filled('starts_at'), 'after_or_equal:starts_at')],
        ]);

        $data['code'] = strtoupper(trim($data['code']));
        $data['is_active'] = $data['is_active'] ?? true;
        $data['min_spend'] = $data['min_spend'] ?? 0;

        if ($data['discount_type'] === 'percent' && $data['discount_value'] > 100) {
            throw ValidationException::withMessages([
                'discount_value' => 'Persentase diskon tidak boleh melebihi 100%.',
            ]);
        }
        if ($data['discount_type'] === 'fixed') {
            $data['max_discount'] = null;
        }

        $promotion = DB::transaction(function () use ($request, $data): Promotion {
            $promotion = Promotion::query()->create($data);
            $this->audit($request, 'admin.promotion.created', $promotion, null, $promotion->getAttributes());

            return $promotion;
        }, 3);

        return response()->json(['promotion' => $promotion], 201);
    }

    public function updatePromotion(Request $request, int $promotionId): JsonResponse
    {
        if ($request->has('code')) {
            $request->merge(['code' => strtoupper(trim((string) $request->input('code')))]);
        }

        $data = $request->validate([
            'code' => ['required', 'string', 'max:50', Rule::unique('promotions', 'code')->ignore($promotionId)],
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string'],
            'discount_type' => ['required', 'string', 'in:fixed,percent'],
            'discount_value' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'min_spend' => ['sometimes', 'numeric', 'min:0'],
            'max_discount' => ['nullable', 'numeric', 'min:0'],
            'is_active' => ['sometimes', 'boolean'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', Rule::when($request->filled('starts_at'), 'after_or_equal:starts_at')],
        ]);

        $data['code'] = strtoupper(trim($data['code']));

        if ($data['discount_type'] === 'percent' && $data['discount_value'] > 100) {
            throw ValidationException::withMessages([
                'discount_value' => 'Persentase diskon tidak boleh melebihi 100%.',
            ]);
        }
        if ($data['discount_type'] === 'fixed') {
            $data['max_discount'] = null;
        }

        $promotion = DB::transaction(function () use ($request, $data, $promotionId): Promotion {
            $promotion = Promotion::query()->lockForUpdate()->findOrFail($promotionId);
            $before = $promotion->getAttributes();
            $promotion->update($data);
            $this->audit($request, 'admin.promotion.updated', $promotion, $before, $promotion->fresh()->getAttributes());

            return $promotion->fresh();
        }, 3);

        return response()->json(['promotion' => $promotion]);
    }

    public function destroyPromotion(Request $request, int $promotionId): JsonResponse
    {
        DB::transaction(function () use ($request, $promotionId): void {
            $promotion = Promotion::query()->lockForUpdate()->findOrFail($promotionId);
            $before = $promotion->getAttributes();
            $promotion->delete();
            $this->audit($request, 'admin.promotion.deleted', $promotion, $before, null);
        }, 3);

        return response()->json([], 204);
    }

    /* -------------------------------------------------------------------------- */
    /* Banners & Store Info                                                       */
    /* -------------------------------------------------------------------------- */

    public function banners(): JsonResponse
    {
        $banners = Banner::query()
            ->orderBy('sort_order')
            ->orderBy('created_at', 'desc')
            ->get();

        return response()->json(['banners' => $banners]);
    }

    public function storeBanner(Request $request): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'subtitle' => ['nullable', 'string', 'max:255'],
            'image_path' => ['nullable', 'string', 'max:255'],
            'link_url' => ['nullable', 'string', 'max:255'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65535'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $data['sort_order'] ??= 0;
        $data['is_active'] ??= true;

        $banner = DB::transaction(function () use ($request, $data): Banner {
            $banner = Banner::query()->create($data);
            $this->audit($request, 'admin.banner.created', $banner, null, $banner->getAttributes());

            return $banner;
        }, 3);

        return response()->json(['banner' => $banner], 201);
    }

    public function updateBanner(Request $request, int $bannerId): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'subtitle' => ['nullable', 'string', 'max:255'],
            'image_path' => ['nullable', 'string', 'max:255'],
            'link_url' => ['nullable', 'string', 'max:255'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65535'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $banner = DB::transaction(function () use ($request, $data, $bannerId): Banner {
            $banner = Banner::query()->lockForUpdate()->findOrFail($bannerId);
            $before = $banner->getAttributes();
            $banner->update($data);
            $this->audit($request, 'admin.banner.updated', $banner, $before, $banner->fresh()->getAttributes());

            return $banner->fresh();
        }, 3);

        return response()->json(['banner' => $banner]);
    }

    public function destroyBanner(Request $request, int $bannerId): JsonResponse
    {
        DB::transaction(function () use ($request, $bannerId): void {
            $banner = Banner::query()->lockForUpdate()->findOrFail($bannerId);
            $before = $banner->getAttributes();
            $banner->delete();
            $this->audit($request, 'admin.banner.deleted', $banner, $before, null);
        }, 3);

        return response()->json([], 204);
    }

    /* -------------------------------------------------------------------------- */
    /* Staff Management (Kasir & Admin)                                           */
    /* -------------------------------------------------------------------------- */

    public function staff(): JsonResponse
    {
        $staff = User::query()
            ->whereIn('role', ['admin', 'cashier'])
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'role', 'is_active', 'created_at']);

        return response()->json(['staff' => $staff]);
    }

    public function storeStaff(Request $request): JsonResponse
    {
        $request->merge([
            'email' => strtolower(trim((string) $request->input('email', ''))),
        ]);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'email' => ['required', 'email', 'max:180', 'unique:users,email'],
            'password' => ['required', 'string', 'min:12'],
            'role' => ['required', 'string', 'in:admin,cashier'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $data['password'] = Hash::make($data['password']);
        $data['is_active'] = $data['is_active'] ?? true;

        $user = DB::transaction(function () use ($request, $data): User {
            $user = User::query()->create($data);
            $this->audit($request, 'admin.staff.created', $user, null, [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
                'is_active' => $user->is_active,
            ]);

            return $user;
        }, 3);

        return response()->json(['staff' => $user->only(['id', 'name', 'email', 'role', 'is_active', 'created_at'])], 201);
    }

    public function updateStaff(Request $request, int $userId): JsonResponse
    {
        $request->merge([
            'email' => strtolower(trim((string) $request->input('email', ''))),
        ]);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'email' => ['required', 'email', 'max:180', Rule::unique('users', 'email')->ignore($userId)],
            'password' => ['nullable', 'string', 'min:12'],
            'role' => ['required', 'string', 'in:admin,cashier'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $currentUser = $request->user();
        if ($currentUser->id === $userId && $data['role'] !== 'admin') {
            throw new BadRequestHttpException('Anda tidak dapat mengubah role akun Anda sendiri menjadi bukan admin.');
        }
        if ($currentUser->id === $userId && array_key_exists('is_active', $data) && ! $data['is_active']) {
            throw new BadRequestHttpException('Anda tidak dapat menonaktifkan akun Anda sendiri.');
        }

        if (! empty($data['password'])) {
            $data['password'] = Hash::make($data['password']);
        } else {
            unset($data['password']);
        }

        $user = DB::transaction(function () use ($request, $data, $userId): User {
            $user = User::query()->lockForUpdate()->findOrFail($userId);
            $before = $user->only(['name', 'email', 'role', 'is_active']);
            $user->update($data);
            $this->audit($request, 'admin.staff.updated', $user, $before, $user->only(['name', 'email', 'role', 'is_active']));

            return $user->fresh();
        }, 3);

        return response()->json(['staff' => $user->only(['id', 'name', 'email', 'role', 'is_active', 'created_at'])]);
    }

    public function toggleStaffStatus(Request $request, int $userId): JsonResponse
    {
        $currentUser = $request->user();
        if ($currentUser->id === $userId) {
            throw new BadRequestHttpException('Anda tidak dapat mengubah status akun Anda sendiri.');
        }

        $user = DB::transaction(function () use ($request, $userId): User {
            $user = User::query()->lockForUpdate()->findOrFail($userId);
            $before = $user->only(['name', 'email', 'role', 'is_active']);
            $user->is_active = ! $user->is_active;
            $user->save();
            $this->audit($request, 'admin.staff.status_toggled', $user, $before, $user->only(['name', 'email', 'role', 'is_active']));

            return $user;
        }, 3);

        return response()->json(['staff' => $user->only(['id', 'name', 'email', 'role', 'is_active', 'created_at'])]);
    }

    /* -------------------------------------------------------------------------- */
    /* Orders Monitor (Semua Pesanan)                                             */
    /* -------------------------------------------------------------------------- */

    public function orders(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:160'],
            'status' => ['nullable', 'string', 'in:MENUNGGU_PEMBAYARAN,PESANAN_DITERIMA,SEDANG_DIBUAT,SIAP_DIAMBIL,SELESAI,DIBATALKAN'],
            'payment_status' => ['nullable', 'string', 'in:MENUNGGU,BERHASIL,GAGAL'],
            'payment_method' => ['nullable', 'string', 'in:cash,qris,edc,midtrans,va'],
            'channel' => ['nullable', 'string', 'in:web,walkin'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
        ]);

        Order::expirePendingOrders();

        $baseQuery = Order::query();

        if (!empty($filters['q'])) {
            $like = '%'.mb_strtolower(trim($filters['q'])).'%';
            $baseQuery->where(function (Builder $sub) use ($like): void {
                $sub->whereRaw('LOWER(order_number) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(daily_ticket_number, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(customer_name) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(customer_phone, \'\')) LIKE ?', [$like]);
            });
        }

        if (!empty($filters['status'])) {
            $baseQuery->where('order_status', $filters['status']);
        }

        if (!empty($filters['payment_status'])) {
            $baseQuery->where('payment_status', $filters['payment_status']);
        }

        if (!empty($filters['payment_method'])) {
            $baseQuery->where('payment_method', $filters['payment_method']);
        }

        if (!empty($filters['channel'])) {
            if ($filters['channel'] === 'walkin') {
                $baseQuery->whereNotNull('user_id');
            } else {
                $baseQuery->whereNull('user_id');
            }
        }

        if (!empty($filters['date_from'])) {
            $from = Carbon::parse($filters['date_from'], 'Asia/Jakarta')->startOfDay();
            [$fromBound] = Order::wibBounds($from, $from);
            $baseQuery->where('created_at', '>=', $fromBound);
        }

        if (!empty($filters['date_to'])) {
            $to = Carbon::parse($filters['date_to'], 'Asia/Jakarta')->endOfDay();
            [, $toBound] = Order::wibBounds($to, $to);
            $baseQuery->where('created_at', '<=', $toBound);
        }

        $totalOrders = (clone $baseQuery)->count();
        $cancelledOrders = (clone $baseQuery)->where('order_status', 'DIBATALKAN')->count();

        $paidQuery = (clone $baseQuery)->where('payment_status', 'BERHASIL');
        $paidOrders = (clone $paidQuery)->count();
        $totalRevenue = round((float) (clone $paidQuery)->sum('total'), 2);
        $totalDiscount = round((float) (clone $paidQuery)
            ->selectRaw('COALESCE(SUM(discount_total + points_discount), 0) as agg')
            ->value('agg'), 2);
        $avgOrderValue = $paidOrders > 0 ? round($totalRevenue / $paidOrders, 2) : 0.0;

        $paidOrderIds = (clone $paidQuery)->select('id');
        $totalItemsSold = (int) OrderItem::query()
            ->whereIn('order_id', $paidOrderIds)
            ->sum('quantity');

        $paymentBreakdown = (clone $paidQuery)
            ->selectRaw('payment_method as method, COUNT(*) as count, COALESCE(SUM(total), 0) as total')
            ->groupBy('payment_method')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($row): array => [
                'method' => $row->method,
                'count' => (int) $row->count,
                'total' => round((float) $row->total, 2),
            ])
            ->values();

        $topProducts = OrderItem::query()
            ->whereIn('order_id', $paidOrderIds)
            ->selectRaw('product_name_snapshot as name, MAX(item_type) as item_type, SUM(quantity) as quantity, COALESCE(SUM(line_total), 0) as revenue')
            ->groupBy('product_name_snapshot')
            ->orderByDesc('quantity')
            ->orderByDesc('revenue')
            ->limit(10)
            ->get()
            ->map(fn ($row): array => [
                'name' => $row->name,
                'item_type' => $row->item_type,
                'quantity' => (int) $row->quantity,
                'revenue' => round((float) $row->revenue, 2),
            ])
            ->values();

        $limit = (!empty($filters['date_from']) || !empty($filters['date_to'])) ? 1500 : 500;

        $orders = (clone $baseQuery)
            ->with(['items' => function ($query): void {
                $query->orderBy('id');
            }, 'payments'])
            ->latest()
            ->limit($limit)
            ->get();

        return response()->json([
            'orders' => $orders,
            'summary' => [
                'total_orders' => $totalOrders,
                'paid_orders' => $paidOrders,
                'cancelled_orders' => $cancelledOrders,
                'total_revenue' => $totalRevenue,
                'total_discount' => $totalDiscount,
                'total_items_sold' => $totalItemsSold,
                'avg_order_value' => $avgOrderValue,
                'payment_breakdown' => $paymentBreakdown,
                'top_products' => $topProducts,
            ],
        ]);
    }

    /* -------------------------------------------------------------------------- */
    /* Audit Logs                                                                 */
    /* -------------------------------------------------------------------------- */

    public function auditLogs(): JsonResponse
    {
        $logs = DB::table('audit_logs')
            ->leftJoin('users', 'audit_logs.actor_id', '=', 'users.id')
            ->select([
                'audit_logs.id',
                'audit_logs.action',
                'audit_logs.subject_type',
                'audit_logs.subject_id',
                'audit_logs.before_snapshot',
                'audit_logs.after_snapshot',
                'audit_logs.ip_address',
                'audit_logs.created_at',
                'users.name as actor_name',
                'users.email as actor_email',
            ])
            ->latest('audit_logs.created_at')
            ->limit(100)
            ->get();

        return response()->json(['audit_logs' => $logs]);
    }

    /* -------------------------------------------------------------------------- */
    /* Helpers                                                                    */
    /* -------------------------------------------------------------------------- */

    private function productRules(): array
    {
        return [
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:160'],
            'slug' => ['nullable', 'string', 'max:180'],
            'description' => ['nullable', 'string'],
            'item_type' => ['required', 'string', 'in:food,drink,other'],
            'price' => ['required', 'numeric', 'decimal:0,2', 'min:0', 'max:9999999999.99'],
            'image_path' => ['nullable', 'string', 'max:255'],
            'allow_notes' => ['sometimes', 'boolean'],
            'option_groups' => ['nullable', 'array', 'max:10'],
            'option_groups.*.name' => ['required', 'string', 'max:60'],
            'option_groups.*.options' => ['required', 'array', 'min:1', 'max:20'],
            'option_groups.*.options.*' => ['required', 'string', 'max:60'],
            'addon_ids' => ['nullable', 'array', 'max:30'],
            'addon_ids.*' => ['integer', 'exists:addons,id'],
            'is_available' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }

    private function addonRules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'],
            'price' => ['required', 'numeric', 'decimal:0,2', 'min:0', 'max:9999999999.99'],
            'is_available' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }

    private function normalizeOptionGroups(?array $groups): ?array
    {
        if (empty($groups)) {
            return null;
        }

        $normalized = [];
        $seenGroupNames = [];

        foreach ($groups as $group) {
            $name = trim((string) ($group['name'] ?? ''));
            if ($name === '' || in_array(mb_strtolower($name), $seenGroupNames, true)) {
                continue;
            }

            $options = [];
            $seenOptions = [];
            foreach (($group['options'] ?? []) as $opt) {
                $optText = trim((string) $opt);
                if ($optText === '' || in_array(mb_strtolower($optText), $seenOptions, true)) {
                    continue;
                }
                $seenOptions[] = mb_strtolower($optText);
                $options[] = $optText;
            }

            if ($options === []) {
                continue;
            }

            $seenGroupNames[] = mb_strtolower($name);
            $normalized[] = [
                'name' => $name,
                'options' => $options,
            ];
        }

        return $normalized !== [] ? $normalized : null;
    }

    /** @param class-string<Model> $modelClass */
    private function uniqueSlug(?string $requestedSlug, string $name, string $modelClass, ?int $ignoreId = null): string
    {
        $base = Str::slug($requestedSlug ?: $name) ?: 'item';
        $candidate = $base;
        $suffix = 2;

        while ($modelClass::query()
            ->when($ignoreId !== null, fn (Builder $query) => $query->whereKeyNot($ignoreId))
            ->where('slug', $candidate)
            ->exists()) {
            $candidate = $base.'-'.$suffix;
            $suffix++;
        }

        return $candidate;
    }

    private function audit(Request $request, string $action, Model $subject, ?array $before, ?array $after): void
    {
        DB::table('audit_logs')->insert([
            'actor_id' => $request->user()->id,
            'action' => $action,
            'subject_type' => $subject::class,
            'subject_id' => (string) $subject->getKey(),
            'before_snapshot' => $before === null ? null : json_encode($before, JSON_THROW_ON_ERROR),
            'after_snapshot' => $after === null ? null : json_encode($after, JSON_THROW_ON_ERROR),
            'ip_address' => $request->ip(),
            'created_at' => now(),
        ]);
    }
}
