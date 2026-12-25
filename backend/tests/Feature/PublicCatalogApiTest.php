<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PublicCatalogApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_menu_endpoint_returns_active_categories_and_available_products(): void
    {
        $now = now();
        $categoryId = DB::table('categories')->insertGetId([
            'name' => 'Kopi',
            'slug' => 'kopi',
            'sort_order' => 1,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('products')->insert([
            [
                'category_id' => $categoryId,
                'name' => 'Es Kopi Susu',
                'slug' => 'es-kopi-susu',
                'item_type' => 'drink',
                'price' => 22000,
                'is_available' => true,
                'is_active' => true,
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'category_id' => $categoryId,
                'name' => 'Menu Habis',
                'slug' => 'menu-habis',
                'item_type' => 'drink',
                'price' => 18000,
                'is_available' => false,
                'is_active' => true,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        $this->getJson('/api/v1/menu')
            ->assertOk()
            ->assertJsonPath('categories.0.slug', 'kopi')
            ->assertJsonCount(2, 'products')
            ->assertJsonPath('products.0.slug', 'es-kopi-susu')
            ->assertJsonPath('products.0.is_available', true)
            ->assertJsonPath('products.0.price', '22000.00')
            ->assertJsonPath('products.1.slug', 'menu-habis')
            ->assertJsonPath('products.1.is_available', false)
            ->assertJsonPath('featured_product_ids', [])
            ->assertJsonMissingPath('addons');
    }

    public function test_menu_featured_product_ids_orders_by_paid_sales_quantity(): void
    {
        $now = now();
        $catId = DB::table('categories')->insertGetId([
            'name' => 'Kopi',
            'slug' => 'kopi-top',
            'sort_order' => 1,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $prodA = DB::table('products')->insertGetId([
            'category_id' => $catId,
            'name' => 'Americano',
            'slug' => 'americano-top',
            'item_type' => 'drink',
            'price' => 20000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $prodB = DB::table('products')->insertGetId([
            'category_id' => $catId,
            'name' => 'Kopi Susu',
            'slug' => 'kopi-susu-top',
            'item_type' => 'drink',
            'price' => 25000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $paidOrderId = DB::table('orders')->insertGetId([
            'order_number' => 'ST-TOP-001',
            'customer_name' => 'Pembeli',
            'order_status' => 'SELESAI',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'cash',
            'subtotal' => 90000,
            'total' => 90000,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $cancelledOrderId = DB::table('orders')->insertGetId([
            'order_number' => 'ST-TOP-002',
            'customer_name' => 'Batal',
            'order_status' => 'DIBATALKAN',
            'payment_status' => 'GAGAL',
            'payment_method' => 'cash',
            'subtotal' => 200000,
            'total' => 200000,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('order_items')->insert([
            [
                'order_id' => $paidOrderId,
                'product_id' => $prodA,
                'product_name_snapshot' => 'Americano',
                'item_type' => 'drink',
                'quantity' => 1,
                'unit_price' => 20000,
                'line_total' => 20000,
                'preparation_status' => 'SIAP',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'order_id' => $paidOrderId,
                'product_id' => $prodB,
                'product_name_snapshot' => 'Kopi Susu',
                'item_type' => 'drink',
                'quantity' => 3,
                'unit_price' => 25000,
                'line_total' => 75000,
                'preparation_status' => 'SIAP',
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'order_id' => $cancelledOrderId,
                'product_id' => $prodA,
                'product_name_snapshot' => 'Americano',
                'item_type' => 'drink',
                'quantity' => 10,
                'unit_price' => 20000,
                'line_total' => 200000,
                'preparation_status' => 'MENUNGGU',
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        $this->getJson('/api/v1/menu')
            ->assertOk()
            ->assertJsonPath('featured_product_ids.0', $prodB)
            ->assertJsonPath('featured_product_ids.1', $prodA);
    }
}
