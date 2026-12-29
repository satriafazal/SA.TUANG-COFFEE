<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Addon;
use App\Models\Bundle;
use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Payment;
use App\Models\Product;
use App\Services\Orders\CreateOrderService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class CashierOrderController extends Controller
{
    public function products(): JsonResponse
    {
        $categories = Category::query()
            ->where('is_active', true)
            ->with('parent:id,name,slug,item_type')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get(['id', 'parent_id', 'name', 'slug', 'item_type', 'description', 'sort_order']);

        $products = Product::query()
            ->where('is_active', true)
            ->with([
                'category:id,parent_id,name,slug,item_type',
                'category.parent:id,name,slug,item_type',
                'addons' => fn ($query) => $query
                    ->where('addons.is_active', true)
                    ->orderBy('addons.name')
                    ->select(['addons.id', 'addons.name', 'addons.price', 'addons.is_available']),
            ])
            ->orderBy('name')
            ->get([
                'id',
                'category_id',
                'name',
                'description',
                'item_type',
                'price',
                'allow_notes',
                'option_groups',
                'is_available',
                'image_path',
            ]);

        $bundles = Bundle::query()
            ->with([
                'category:id,name,slug',
                'components.product' => fn ($query) => $query
                    ->withTrashed()
                    ->select(['id', 'name', 'price', 'item_type', 'is_available', 'is_active', 'deleted_at']),
            ])
            ->orderBy('name')
            ->get(['id', 'category_id', 'name', 'slug', 'description', 'price', 'starts_at', 'ends_at', 'is_active', 'image_path']);

        $addons = Addon::query()
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'price', 'is_available']);

        return response()->json([
            'categories' => $categories,
            'products' => $products,
            'bundles' => $bundles,
            'addons' => $addons,
        ]);
    }

    public function updateAddonAvailability(Request $request, int $addonId): JsonResponse
    {
        $data = $request->validate(['is_available' => ['required', 'boolean']]);

        $addon = DB::transaction(function () use ($addonId, $data): Addon {
            $addon = Addon::query()
                ->where('is_active', true)
                ->whereKey($addonId)
                ->lockForUpdate()
                ->firstOrFail();
            $addon->update(['is_available' => $data['is_available']]);

            return $addon->fresh();
        }, 3);

        return response()->json(['addon' => $addon]);
    }

    public function updateProductAvailability(Request $request, int $productId): JsonResponse
    {
        $data = $request->validate(['is_available' => ['required', 'boolean']]);

        $product = DB::transaction(function () use ($productId, $data): Product {
            $product = Product::query()
                ->where('is_active', true)
                ->whereKey($productId)
                ->lockForUpdate()
                ->firstOrFail();
            $product->update(['is_available' => $data['is_available']]);

            return $product->fresh();
        }, 3);

        return response()->json(['product' => $product]);
    }

    public function updateBundleAvailability(Request $request, int $bundleId): JsonResponse
    {
        $data = $request->validate(['is_active' => ['required', 'boolean']]);

        $bundle = DB::transaction(function () use ($bundleId, $data): Bundle {
            $bundle = Bundle::query()
                ->whereKey($bundleId)
                ->lockForUpdate()
                ->firstOrFail();
            $bundle->update(['is_active' => $data['is_active']]);

            return $bundle->fresh()->load([
                'components.product' => fn ($query) => $query
                    ->withTrashed()
                    ->select(['id', 'name', 'price', 'item_type', 'is_available', 'is_active', 'deleted_at']),
            ]);
        }, 3);

        return response()->json(['bundle' => $bundle]);
    }

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'in:MENUNGGU_PEMBAYARAN,PESANAN_DITERIMA,SEDANG_DIBUAT,SIAP_DIAMBIL,SELESAI,DIBATALKAN'],
            'scope' => ['nullable', 'string', 'in:all,active,completed,cancelled'],
            'q' => ['nullable', 'string', 'max:160'],
            'date' => ['nullable', 'date'],
            'all_dates' => ['nullable', 'boolean'],
        ]);

        Order::expirePendingOrders();

        $query = Order::query();

        // Default: filter by today's WIB date so queue repeats daily even under PgBouncer pooling
        if (empty($filters['all_dates'])) {
            $date = $filters['date'] ?? null;
            $query->whereBetween('created_at', Order::wibDayRange($date));
        }

        // Apply scope if specified
        $scope = $filters['scope'] ?? 'all';
        if ($scope === 'active') {
            $query->whereNotIn('order_status', ['SELESAI', 'DIBATALKAN']);
        } elseif ($scope === 'completed') {
            $query->where('order_status', 'SELESAI');
        } elseif ($scope === 'cancelled') {
            $query->where('order_status', 'DIBATALKAN');
        }

        $query->where(function (Builder $nested): void {
            $nested->where('payment_method', 'cash')
                ->orWhere(function (Builder $onlineQuery): void {
                    $onlineQuery->where('payment_method', '!=', 'cash')
                        ->where('payment_status', 'BERHASIL')
                        ->where('order_status', '!=', 'MENUNGGU_PEMBAYARAN');
                });
        });

        if (!empty($filters['status'])) {
            $query->where('order_status', $filters['status']);
        }

        if (!empty($filters['q'])) {
            $pattern = '%'.mb_strtolower(trim((string) $filters['q'])).'%';
            $query->where(fn (Builder $nested) => $nested
                ->whereRaw('LOWER(order_number) LIKE ?', [$pattern])
                ->orWhereRaw('LOWER(COALESCE(daily_ticket_number, \'\')) LIKE ?', [$pattern])
                ->orWhereRaw('LOWER(customer_name) LIKE ?', [$pattern]));
        }

        $orders = $query->with(['items', 'payments', 'latestCancellation'])
            ->latest()
            ->limit(200)
            ->get();

        return response()->json(['orders' => $orders]);
    }

    public function store(Request $request, CreateOrderService $service): JsonResponse
    {
        $data = $request->validate([
            'customer_name' => ['required', 'string', 'max:160'],
            'customer_phone' => ['nullable', 'string', 'max:32'],
            'payment_method' => ['required', 'string', 'in:cash,qris,edc'],
            'confirm_immediately' => ['nullable', 'boolean'],
            'promo_code' => ['nullable', 'string', 'max:50'],
            'items' => ['required', 'array', 'min:1', 'max:30'],
            'items.*.product_id' => ['nullable', 'required_without:items.*.bundle_id', 'integer', 'exists:products,id'],
            'items.*.bundle_id' => ['nullable', 'required_without:items.*.product_id', 'integer', 'exists:bundles,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:30'],
            'items.*.special_instructions' => ['nullable', 'string', 'max:500'],
            'items.*.selected_options' => ['nullable', 'array'],
            'items.*.selected_options.*' => ['required', 'string', 'max:60'],
            'items.*.addon_ids' => ['nullable', 'array', 'max:20'],
            'items.*.addon_ids.*' => ['required', 'integer', 'exists:addons,id'],
        ]);

        $data['customer_name'] = trim($data['customer_name']);
        if ($data['customer_name'] === '') {
            return response()->json([
                'message' => 'Nama pelanggan wajib diisi.',
                'errors' => ['customer_name' => ['Nama pelanggan wajib diisi.']],
            ], 422);
        }

        $data['customer_phone'] = Order::normalizeIndonesianPhone($data['customer_phone'] ?? null);
        $data['payment_method'] = Str::lower($data['payment_method']);

        $idempotencyKey = $request->header('Idempotency-Key');
        if ($idempotencyKey !== null && (strlen($idempotencyKey) > 96 || trim($idempotencyKey) === '')) {
            return response()->json(['message' => 'Header Idempotency-Key tidak valid.'], 422);
        }

        $order = $service->create($data, $idempotencyKey, (int) $request->user()->id);

        $message = $order->payment_status === 'BERHASIL'
            ? 'Pesanan walk-in berhasil dibuat dan langsung dikonfirmasi lunas.'
            : 'Pesanan walk-in dicatat. Menunggu konfirmasi pembayaran tunai.';

        return response()->json([
            'order' => $order,
            'message' => $message,
        ], 201);
    }

    public function completed(Request $request): JsonResponse
    {
        $filters = $request->validate(['q' => ['nullable', 'string', 'max:160']]);
        $orders = Order::query()
            ->where('order_status', 'SELESAI')
            ->when($filters['q'] ?? null, function (Builder $query, string $term): void {
                $pattern = '%'.mb_strtolower(trim($term)).'%';
                $query->where(fn (Builder $nested) => $nested
                    ->whereRaw('LOWER(order_number) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(COALESCE(daily_ticket_number, \'\')) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(customer_name) LIKE ?', [$pattern]));
            })
            ->with(['items', 'payments'])
            ->orderByDesc('completed_at')
            ->limit(100)
            ->get();

        return response()->json(['orders' => $orders]);
    }

    public function cancelled(Request $request): JsonResponse
    {
        $filters = $request->validate(['q' => ['nullable', 'string', 'max:160']]);
        $orders = Order::query()
            ->where('order_status', 'DIBATALKAN')
            ->when($filters['q'] ?? null, function (Builder $query, string $term): void {
                $pattern = '%'.mb_strtolower(trim($term)).'%';
                $query->where(fn (Builder $nested) => $nested
                    ->whereRaw('LOWER(order_number) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(COALESCE(daily_ticket_number, \'\')) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(customer_name) LIKE ?', [$pattern]));
            })
            ->with(['items', 'payments', 'latestCancellation'])
            ->orderByDesc('cancelled_at')
            ->orderByDesc('updated_at')
            ->limit(100)
            ->get();

        return response()->json(['orders' => $orders]);
    }

    public function confirmPayment(Request $request, string $orderNumber): JsonResponse
    {
        $result = DB::transaction(function () use ($request, $orderNumber): array {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();
            if ($order->expires_at && $order->expires_at->isPast()) {
                $previousStatus = $order->order_status;
                $order->update([
                    'order_status' => 'DIBATALKAN',
                    'payment_status' => 'GAGAL',
                    'cancelled_at' => now(),
                ]);
                $order->payments()->where('status', 'MENUNGGU')->update([
                    'status' => 'KADALUARSA',
                ]);
                $refunded = $order->refundRedeemedPointsIfCancelled($previousStatus, 'Batas waktu pembayaran tunai telah kedaluwarsa.');
                if (!$refunded) {
                    $order->statusHistory()->create([
                        'from_status' => $previousStatus,
                        'to_status' => 'DIBATALKAN',
                        'reason' => 'Batas waktu pembayaran tunai telah kedaluwarsa.',
                    ]);
                }

                return ['expired' => true, 'order' => $order];
            }
            if ($order->payment_method !== 'cash' || $order->payment_status !== 'MENUNGGU' || $order->order_status !== 'MENUNGGU_PEMBAYARAN') {
                throw new ConflictHttpException('Pembayaran ini tidak dapat dikonfirmasi ulang atau bukan pembayaran Cash.');
            }

            /** @var Payment|null $payment */
            $payment = $order->payments()->lockForUpdate()->where('status', 'MENUNGGU')->first();
            if (!$payment) {
                throw new ConflictHttpException('Pembayaran menunggu tidak ditemukan.');
            }

            $now = now();
            $payment->update([
                'status' => 'BERHASIL',
                'verified_by' => $request->user()->id,
                'verified_at' => $now,
            ]);
            $order->update([
                'payment_status' => 'BERHASIL',
                'order_status' => 'SEDANG_DIBUAT',
                'confirmed_at' => $now,
                'expires_at' => null,
            ]);

            $order->items()->where('preparation_status', 'MENUNGGU')->update([
                'preparation_status' => 'DIPROSES',
            ]);

            if ($order->customer_id && ($customer = \App\Models\Customer::query()->whereKey($order->customer_id)->lockForUpdate()->first())) {
                $earnedPoints = app(\App\Services\Loyalty\LoyaltyService::class)->calculateEarnedPoints((float) $order->total);
                if ($earnedPoints > 0) {
                    $customer->increment('points_balance', $earnedPoints);
                }
            }
            $order->statusHistory()->create([
                'from_status' => 'MENUNGGU_PEMBAYARAN',
                'to_status' => 'SEDANG_DIBUAT',
                'actor_id' => $request->user()->id,
                'reason' => 'Kasir mengonfirmasi pembayaran Cash dan pesanan langsung diproses.',
            ]);
            $order->printJobs()->createMany([
                ['document_type' => 'invoice', 'destination' => 'cashier', 'status' => 'MENUNGGU'],
                ['document_type' => 'kot', 'destination' => 'kitchen_bar', 'status' => 'MENUNGGU'],
            ]);

            return ['expired' => false, 'order' => $order->load(['items', 'payments'])];
        }, 3);

        if ($result['expired']) {
            throw new ConflictHttpException('Batas waktu pembayaran tunai telah kedaluwarsa. Pesanan dibatalkan.');
        }

        return response()->json(['order' => $result['order']]);
    }

    public function confirmOnline(Request $request, string $orderNumber): JsonResponse
    {
        $order = DB::transaction(function () use ($request, $orderNumber): Order {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();

            if ($order->payment_method === 'cash') {
                throw new ConflictHttpException('Pesanan tunai harus dikonfirmasi melalui konfirmasi pembayaran tunai.');
            }

            if ($order->payment_status !== 'BERHASIL') {
                throw new ConflictHttpException('Pembayaran cashless belum terverifikasi lunas.');
            }

            /** @var Payment|null $payment */
            $payment = $order->payments()->lockForUpdate()->where('status', 'BERHASIL')->latest()->first()
                ?: $order->payments()->first();

            $now = now();
            if ($payment) {
                $payment->update([
                    'verified_by' => $request->user()->id,
                    'verified_at' => $payment->verified_at ?? $now,
                ]);
            }

            if ($order->order_status === 'PESANAN_DITERIMA') {
                $order->update(['order_status' => 'SEDANG_DIBUAT']);
                $order->items()->where('preparation_status', 'MENUNGGU')->update([
                    'preparation_status' => 'DIPROSES',
                ]);
                $order->statusHistory()->create([
                    'from_status' => 'PESANAN_DITERIMA',
                    'to_status' => 'SEDANG_DIBUAT',
                    'actor_id' => $request->user()->id,
                    'reason' => 'Kasir mengonfirmasi pembayaran cashless dan pesanan langsung diproses.',
                ]);
            } else {
                $order->statusHistory()->create([
                    'from_status' => $order->order_status,
                    'to_status' => $order->order_status,
                    'actor_id' => $request->user()->id,
                    'reason' => 'Kasir mengonfirmasi pesanan cashless dan mencetak struk.',
                ]);
            }

            $order->printJobs()->where('status', 'MENUNGGU')->update([
                'status' => 'SELESAI',
                'printed_at' => $now,
            ]);

            return $order->load(['items', 'payments']);
        }, 3);

        return response()->json(['order' => $order]);
    }

    public function updatePreparationGroupStatus(Request $request, string $orderNumber): JsonResponse
    {
        $data = $request->validate([
            'item_type' => ['required', 'string', 'in:drink,food,other'],
            'status' => ['required', 'string', 'in:DIPROSES,SIAP'],
        ]);

        $result = DB::transaction(function () use ($request, $orderNumber, $data): array {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();
            if (!in_array($order->order_status, ['PESANAN_DITERIMA', 'SEDANG_DIBUAT', 'SIAP_DIAMBIL'], true)) {
                throw new ConflictHttpException('Kategori hanya dapat diperbarui saat pesanan diterima atau sedang dibuat.');
            }

            $targetType = $data['item_type'];
            $items = $order->items()
                ->where(function ($query) use ($targetType) {
                    if ($targetType === 'drink') {
                        $query->whereIn('item_type', ['drink', 'bundle']);
                    } else {
                        $query->where('item_type', $targetType);
                    }
                })
                ->lockForUpdate()
                ->get();
            if ($items->isEmpty()) {
                throw new ConflictHttpException('Kategori tersebut tidak ditemukan pada pesanan ini.');
            }

            $items->each(fn (OrderItem $item) => $item->update(['preparation_status' => $data['status']]));
            $allReady = !$order->items()->where('preparation_status', '!=', 'SIAP')->exists();
            $nextStatus = $allReady ? 'SIAP_DIAMBIL' : 'SEDANG_DIBUAT';
            if ($order->order_status !== $nextStatus) {
                $previous = $order->order_status;
                $order->update(['order_status' => $nextStatus]);
                $groupLabel = match ($data['item_type']) {
                    'food' => 'Makanan',
                    'drink' => 'Minuman',
                    default => 'Lainnya',
                };
                $order->statusHistory()->create([
                    'from_status' => $previous,
                    'to_status' => $nextStatus,
                    'actor_id' => $request->user()->id,
                    'reason' => "Kasir memperbarui kesiapan kategori {$groupLabel}.",
                ]);
            }

            return ['item_type' => $data['item_type'], 'order_status' => $nextStatus];
        }, 3);

        return response()->json($result);
    }

    public function complete(Request $request, string $orderNumber): JsonResponse
    {
        $order = DB::transaction(function () use ($request, $orderNumber): Order {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();
            if ($order->order_status !== 'SIAP_DIAMBIL' || $order->payment_status !== 'BERHASIL') {
                throw new ConflictHttpException('Pesanan hanya dapat diselesaikan setelah seluruh item siap dan pembayaran valid.');
            }

            $now = now();
            $order->update(['order_status' => 'SELESAI', 'completed_at' => $now]);
            $order->statusHistory()->create([
                'from_status' => 'SIAP_DIAMBIL',
                'to_status' => 'SELESAI',
                'actor_id' => $request->user()->id,
                'reason' => 'Pesanan diserahkan kepada pelanggan.',
            ]);

            return $order->load(['items', 'payments']);
        }, 3);

        return response()->json(['order' => $order]);
    }
}
