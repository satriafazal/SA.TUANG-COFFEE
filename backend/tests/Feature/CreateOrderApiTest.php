<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Order;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class CreateOrderApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_can_place_cash_order_with_server_calculated_total(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Kopi Susu',
            'slug' => 'kopi-susu',
            'item_type' => 'drink',
            'price' => 22000,
            'allow_notes' => true,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $response = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Ayu',
            'payment_method' => 'cash',
            'items' => [
                ['product_id' => $productId, 'quantity' => 2, 'special_instructions' => 'Less ice'],
            ],
        ])->assertCreated()
            ->assertJsonPath('order.customer_name', 'Ayu')
            ->assertJsonPath('order.payment_status', 'MENUNGGU')
            ->assertJsonPath('order.order_status', 'MENUNGGU_PEMBAYARAN')
            ->assertJsonPath('order.total', '44000.00');

        $this->assertDatabaseHas('orders', [
            'id' => $response->json('order.id'),
            'payment_status' => 'MENUNGGU',
            'total' => 44000,
        ]);
        $this->assertDatabaseHas('payments', [
            'order_id' => $response->json('order.id'),
            'method' => 'cash',
            'status' => 'MENUNGGU',
        ]);
    }

    public function test_unavailable_product_is_rejected_without_creating_an_order(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Habis',
            'slug' => 'habis',
            'item_type' => 'food',
            'price' => 18000,
            'is_available' => false,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $this->postJson('/api/v1/orders', [
            'customer_name' => 'Ayu',
            'payment_method' => 'cash',
            'items' => [['product_id' => $productId, 'quantity' => 1]],
        ])->assertUnprocessable();

        $this->assertDatabaseCount('orders', 0);
    }

    public function test_customer_can_validate_and_apply_promo_code(): void
    {
        $now = now();
        DB::table('promotions')->insert([
            'code' => 'HEMAT10',
            'name' => 'Diskon 10%',
            'discount_type' => 'percent',
            'discount_value' => 10,
            'min_spend' => 30000,
            'max_discount' => 5000,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Below min spend
        $this->postJson('/api/v1/promotions/validate', [
            'code' => 'HEMAT10',
            'subtotal' => 20000,
        ])->assertUnprocessable()
            ->assertJsonPath('valid', false);

        // Valid subtotal
        $this->postJson('/api/v1/promotions/validate', [
            'code' => 'HEMAT10',
            'subtotal' => 40000,
        ])->assertOk()
            ->assertJsonPath('valid', true)
            ->assertJsonPath('discount_amount', 4000);

        // Order with promo
        $productId = DB::table('products')->insertGetId([
            'name' => 'Latte',
            'slug' => 'latte',
            'item_type' => 'drink',
            'price' => 20000,
            'allow_notes' => false,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Budi',
            'payment_method' => 'cash',
            'promo_code' => 'HEMAT10',
            'items' => [
                ['product_id' => $productId, 'quantity' => 2],
            ],
        ])->assertCreated()
            ->assertJsonPath('order.subtotal', '40000.00')
            ->assertJsonPath('order.discount_total', '4000.00')
            ->assertJsonPath('order.total', '36000.00');

        $this->assertDatabaseHas('orders', [
            'id' => $res->json('order.id'),
            'subtotal' => 40000,
            'discount_total' => 4000,
            'total' => 36000,
        ]);
    }

    public function test_customer_can_order_menu_bundle(): void
    {
        $now = now();
        $prod1 = DB::table('products')->insertGetId([
            'name' => 'Kopi',
            'slug' => 'kopi',
            'item_type' => 'drink',
            'price' => 15000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $prod2 = DB::table('products')->insertGetId([
            'name' => 'Roti',
            'slug' => 'roti',
            'item_type' => 'food',
            'price' => 12000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $bundleId = DB::table('bundles')->insertGetId([
            'name' => 'Paket Sarapan',
            'slug' => 'paket-sarapan',
            'price' => 22000,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('bundle_components')->insert([
            ['bundle_id' => $bundleId, 'product_id' => $prod1, 'quantity' => 1, 'created_at' => $now, 'updated_at' => $now],
            ['bundle_id' => $bundleId, 'product_id' => $prod2, 'quantity' => 1, 'created_at' => $now, 'updated_at' => $now],
        ]);

        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Citra',
            'payment_method' => 'cash',
            'items' => [
                ['bundle_id' => $bundleId, 'quantity' => 1],
            ],
        ])->assertCreated()
            ->assertJsonPath('order.total', '22000.00');

        $this->assertDatabaseHas('order_items', [
            'order_id' => $res->json('order.id'),
            'bundle_id' => $bundleId,
            'product_id' => null,
            'item_type' => 'bundle',
            'unit_price' => 22000,
        ]);
    }

    public function test_product_option_groups_are_validated_and_formatted_into_order_items(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Nasi Goreng Sa.tuang',
            'slug' => 'nasi-goreng-satuang',
            'item_type' => 'food',
            'price' => 32000,
            'allow_notes' => false,
            'option_groups' => json_encode([
                ['name' => 'Level Pedas', 'options' => ['Tidak Pedas', 'Sedang', 'Pedas']],
            ]),
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Missing or invalid option should fail validation
        $this->postJson('/api/v1/orders', [
            'customer_name' => 'Dina',
            'payment_method' => 'cash',
            'items' => [
                ['product_id' => $productId, 'quantity' => 1, 'selected_options' => ['Level Pedas' => 'Extra Gila']],
            ],
        ])->assertUnprocessable();

        // Valid option should succeed and populate special_instructions
        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Dina',
            'payment_method' => 'cash',
            'items' => [
                ['product_id' => $productId, 'quantity' => 1, 'selected_options' => ['Level Pedas' => 'Pedas']],
            ],
        ])->assertCreated();

        $this->assertDatabaseHas('order_items', [
            'order_id' => $res->json('order.id'),
            'product_id' => $productId,
            'special_instructions' => 'Pedas',
        ]);
    }

    public function test_product_addons_are_validated_and_priced_server_side(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Es Kopi Susu',
            'slug' => 'es-kopi-susu',
            'item_type' => 'drink',
            'price' => 22000,
            'allow_notes' => false,
            'option_groups' => json_encode([
                ['name' => 'Tingkat Gula', 'options' => ['Gula Normal', 'Sedikit Gula']],
            ]),
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $attachedAddonId = DB::table('addons')->insertGetId([
            'name' => 'Extra Shot',
            'price' => 5000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $unattachedAddonId = DB::table('addons')->insertGetId([
            'name' => 'Telur Mata Sapi',
            'price' => 5000,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('product_addons')->insert([
            'product_id' => $productId,
            'addon_id' => $attachedAddonId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        // Unattached addon must be rejected
        $this->postJson('/api/v1/orders', [
            'customer_name' => 'Raka',
            'payment_method' => 'cash',
            'items' => [
                [
                    'product_id' => $productId,
                    'quantity' => 1,
                    'selected_options' => ['Tingkat Gula' => 'Sedikit Gula'],
                    'addon_ids' => [$unattachedAddonId],
                ],
            ],
        ])->assertUnprocessable();

        // Valid attached addon increases unit price and formats instructions
        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Raka',
            'payment_method' => 'cash',
            'items' => [
                [
                    'product_id' => $productId,
                    'quantity' => 2,
                    'selected_options' => ['Tingkat Gula' => 'Sedikit Gula'],
                    'addon_ids' => [$attachedAddonId],
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('order.total', '54000.00');

        $this->assertDatabaseHas('order_items', [
            'order_id' => $res->json('order.id'),
            'product_id' => $productId,
            'unit_price' => 27000,
            'line_total' => 54000,
            'special_instructions' => "Sedikit Gula\n+ Extra Shot (+Rp 5.000)",
        ]);
    }

    public function test_guest_can_cancel_own_unpaid_order_and_strangers_are_blocked(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Americano',
            'slug' => 'americano',
            'item_type' => 'drink',
            'price' => 20000,
            'allow_notes' => false,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Sinta',
            'guest_device_token' => 'guest-dev-cancel-1',
            'payment_method' => 'cash',
            'items' => [
                ['product_id' => $productId, 'quantity' => 1],
            ],
        ])->assertCreated();

        $orderNumber = $res->json('order.order_number');

        // Without token or with wrong token or name-only fallback must be denied (403)
        $this->postJson("/api/v1/orders/{$orderNumber}/cancel")->assertStatus(403);
        $this->postJson("/api/v1/orders/{$orderNumber}/cancel", [
            'device_token' => 'wrong-token',
        ])->assertStatus(403);
        $this->postJson("/api/v1/orders/{$orderNumber}/cancel", [
            'customer_name' => 'Sinta',
        ])->assertStatus(403);

        // Owner device token succeeds
        $this->postJson("/api/v1/orders/{$orderNumber}/cancel", [
            'device_token' => 'guest-dev-cancel-1',
        ])->assertOk()
            ->assertJsonPath('order.order_status', 'DIBATALKAN')
            ->assertJsonPath('order.payment_status', 'GAGAL')
            ->assertJsonPath('order.cancellation_type', 'customer');

        $this->assertDatabaseHas('orders', [
            'order_number' => $orderNumber,
            'order_status' => 'DIBATALKAN',
            'payment_status' => 'GAGAL',
        ]);
        $this->assertDatabaseHas('payments', [
            'order_id' => $res->json('order.id'),
            'status' => 'GAGAL',
        ]);

        // Re-cancelling returns 409 Conflict
        $this->postJson("/api/v1/orders/{$orderNumber}/cancel", [
            'device_token' => 'guest-dev-cancel-1',
        ])->assertStatus(409);
    }

    public function test_member_cancelling_unpaid_order_refunds_points_and_rejects_paid_orders(): void
    {
        $now = now();
        $productId = DB::table('products')->insertGetId([
            'name' => 'Matcha Latte',
            'slug' => 'matcha-latte',
            'item_type' => 'drink',
            'price' => 30000,
            'allow_notes' => false,
            'is_available' => true,
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $member = Customer::create([
            'name' => 'Dika Member',
            'email' => 'dika@example.com',
            'phone' => '081299988877',
            'password' => bcrypt('password123'),
            'points_balance' => 20,
        ]);

        Sanctum::actingAs($member, ['*']);

        $res = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Dika Member',
            'payment_method' => 'cash',
            'points_redeemed' => 10,
            'items' => [
                ['product_id' => $productId, 'quantity' => 1],
            ],
        ])->assertCreated();

        $this->assertEquals(10, $member->fresh()->points_balance);

        $orderNumber = $res->json('order.order_number');

        $this->postJson("/api/v1/orders/{$orderNumber}/cancel")
            ->assertOk()
            ->assertJsonPath('order.order_status', 'DIBATALKAN')
            ->assertJsonPath('order.payment_status', 'GAGAL')
            ->assertJsonPath('order.cancellation_type', 'customer');

        // Points fully refunded back to 20
        $this->assertEquals(20, $member->fresh()->points_balance);

        // Paid / processing orders cannot be cancelled by customer
        $paidOrder = Order::create([
            'order_number' => 'ST-261229-PAID01',
            'customer_id' => $member->id,
            'customer_name' => 'Dika Member',
            'order_status' => 'SEDANG_DIBUAT',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'cash',
            'subtotal' => '30000.00',
            'total' => '30000.00',
        ]);

        $this->postJson("/api/v1/orders/{$paidOrder->order_number}/cancel")
            ->assertStatus(409);
    }
}
