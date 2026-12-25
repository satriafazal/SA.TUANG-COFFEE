<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Banner;
use App\Models\Bundle;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class MenuController extends Controller
{
    public function index(): JsonResponse
    {
        $categories = Category::query()
            ->where('is_active', true)
            ->with('parent:id,name,slug,item_type')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get(['id', 'parent_id', 'name', 'slug', 'item_type', 'description', 'sort_order']);

        $products = Product::query()
            ->where('is_active', true)
            ->where(function ($query): void {
                $query->whereNull('category_id')
                    ->orWhereHas('category', fn ($category) => $category->where('is_active', true));
            })
            ->with([
                'category:id,parent_id,name,slug,item_type',
                'category.parent:id,name,slug,item_type',
                'addons' => fn ($query) => $query
                    ->where('is_active', true)
                    ->orderBy('addons.name')
                    ->select(['addons.id', 'addons.name', 'addons.price', 'addons.is_available']),
            ])
            ->orderByDesc('is_available')
            ->orderBy('name')
            ->get([
                'id',
                'category_id',
                'name',
                'slug',
                'description',
                'item_type',
                'price',
                'image_path',
                'allow_notes',
                'option_groups',
                'is_available',
            ]);

        $now = Order::wibTimestamp(now('Asia/Jakarta'));
        $bundles = Bundle::query()
            ->where('is_active', true)
            ->where(function ($query): void {
                $query->whereNull('category_id')
                    ->orWhereHas('category', fn ($category) => $category->where('is_active', true));
            })
            ->where(function ($query) use ($now): void {
                $query->whereNull('starts_at')->orWhere('starts_at', '<=', $now);
            })
            ->where(function ($query) use ($now): void {
                $query->whereNull('ends_at')->orWhere('ends_at', '>=', $now);
            })
            ->with([
                'category:id,parent_id,name,slug',
                'components.product' => fn ($query) => $query
                    ->withTrashed()
                    ->select(['id', 'name', 'item_type', 'price', 'is_available', 'is_active', 'deleted_at']),
            ])
            ->orderBy('name')
            ->get([
                'id',
                'category_id',
                'name',
                'slug',
                'description',
                'price',
                'image_path',
                'is_active',
            ]);

        $banners = Banner::query()
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->orderBy('created_at', 'desc')
            ->get([
                'id',
                'title',
                'subtitle',
                'image_path',
                'link_url',
            ]);

        $availableProductIds = $products->where('is_available', true)->pluck('id')->all();
        $featuredProductIds = empty($availableProductIds)
            ? []
            : DB::table('order_items')
                ->join('orders', 'orders.id', '=', 'order_items.order_id')
                ->whereIn('order_items.product_id', $availableProductIds)
                ->where('orders.payment_status', 'BERHASIL')
                ->where('orders.order_status', '!=', 'DIBATALKAN')
                ->groupBy('order_items.product_id')
                ->selectRaw('order_items.product_id, SUM(order_items.quantity) as sold_qty')
                ->orderByDesc('sold_qty')
                ->orderBy('order_items.product_id')
                ->limit(6)
                ->pluck('order_items.product_id')
                ->map(fn ($id): int => (int) $id)
                ->values()
                ->all();

        return response()->json([
            'categories' => $categories,
            'products' => $products,
            'bundles' => $bundles,
            'banners' => $banners,
            'featured_product_ids' => $featuredProductIds,
        ]);
    }
}
