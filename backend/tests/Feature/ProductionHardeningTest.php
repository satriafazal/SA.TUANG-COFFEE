<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderStatusHistory;
use App\Models\PrintJob;
use App\Models\Product;
use App\Models\Promotion;
use App\Models\User;
use Database\Seeders\AdminUserSeeder;
use Database\Seeders\CashierUserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ProductionHardeningTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Config::set('services.midtrans.server_key', 'SB-Mid-server-test-secret-key-123');
        Config::set('services.midtrans.client_key', 'SB-Mid-client-test-key-456');
    }

    public function test_staff_me_and_logout_reject_customer_token_with_403_instead_of_500(): void
    {
        $customer = Customer::create([
            'name' => 'Member Test',
            'email' => 'member.guard@example.com',
            'phone' => '081234567890',
            'password' => Hash::make('password123'),
            'points_balance' => 10,
        ]);

        $token = $customer->createToken('customer-web')->plainTextToken;

        $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/v1/auth/me')
            ->assertStatus(403);

        $this->withHeader('Authorization', 'Bearer ' . $token)
            ->postJson('/api/v1/auth/logout')
            ->assertStatus(403);
    }

    public function test_case_insensitive_login_and_registration_for_staff_and_member(): void
    {
        User::create([
            'name' => 'Kasir Pagi',
            'email' => 'Kasir.Pagi@Satuang.id',
            'password' => Hash::make('secret1234'),
            'role' => 'cashier',
            'is_active' => true,
        ]);

        $this->postJson('/api/v1/auth/login', [
            'email' => '  kasir.pagi@satuang.id ',
            'password' => 'secret1234',
        ])->assertOk()
            ->assertJsonPath('user.email', 'Kasir.Pagi@Satuang.id');

        $registerRes = $this->postJson('/api/v1/members/register', [
            'name' => 'Pelanggan Baru',
            'email' => '  Pelanggan.Baru@Example.COM ',
            'phone' => '081299988877',
            'password' => 'password123',
            'password_confirmation' => 'password123',
        ]);

        $registerRes->assertCreated()
            ->assertJsonPath('customer.email', 'pelanggan.baru@example.com');

        // Duplicate mixed-case registration should be rejected cleanly by validation
        $this->postJson('/api/v1/members/register', [
            'name' => 'Pelanggan Duplikat',
            'email' => 'PELANGGAN.BARU@example.com',
            'phone' => '081299988878',
            'password' => 'password123',
            'password_confirmation' => 'password123',
        ])->assertStatus(422);

        $this->postJson('/api/v1/members/login', [
            'identifier' => 'PELANGGAN.BARU@EXAMPLE.COM',
            'password' => 'password123',
        ])->assertOk()
            ->assertJsonPath('customer.email', 'pelanggan.baru@example.com');
    }

    public function test_midtrans_webhook_fails_closed_when_server_key_missing_in_production(): void
    {
        Config::set('services.midtrans.server_key', '');
        app()->detectEnvironment(fn () => 'production');

        try {
            $this->postJson('/api/v1/payments/midtrans-webhook', [
                'order_id' => 'ST-261224-NONE',
                'status_code' => '200',
                'gross_amount' => '25000.00',
                'signature_key' => 'any',
                'transaction_status' => 'settlement',
            ])->assertStatus(503);
        } finally {
            app()->detectEnvironment(fn () => 'testing');
        }
    }

    public function test_midtrans_webhook_rejects_gross_amount_mismatch_and_is_idempotent(): void
    {
        $member = Customer::create([
            'name' => 'Member Idempoten',
            'email' => 'idempoten@example.com',
            'phone' => '081211112222',
            'password' => Hash::make('password123'),
            'points_balance' => 0,
        ]);

        $order = Order::create([
            'order_number' => 'ST-261224-IDEMP1',
            'daily_ticket_number' => '#009',
            'customer_id' => $member->id,
            'customer_name' => 'Member Idempoten',
            'order_status' => 'MENUNGGU_PEMBAYARAN',
            'payment_status' => 'MENUNGGU',
            'payment_method' => 'midtrans',
            'subtotal' => '30000.00',
            'total' => '30000.00',
            'points_redeemed' => 0,
            'expires_at' => now()->addMinutes(15),
        ]);

        $order->payments()->create([
            'method' => 'midtrans',
            'provider' => 'midtrans',
            'provider_reference' => 'snap-idemp-1',
            'amount' => '30000.00',
            'status' => 'MENUNGGU',
        ]);

        $serverKey = 'SB-Mid-server-test-secret-key-123';

        // Mismatched gross_amount even with mathematically valid signature must be rejected
        $tamperedAmount = '1000.00';
        $tamperedSignature = hash('sha512', $order->order_number . '200' . $tamperedAmount . $serverKey);
        $this->postJson('/api/v1/payments/midtrans-webhook', [
            'order_id' => $order->order_number,
            'status_code' => '200',
            'gross_amount' => $tamperedAmount,
            'signature_key' => $tamperedSignature,
            'transaction_status' => 'settlement',
        ])->assertStatus(422);

        $validAmount = '30000.00';
        $validSignature = hash('sha512', $order->order_number . '200' . $validAmount . $serverKey);
        $payload = [
            'order_id' => $order->order_number,
            'status_code' => '200',
            'gross_amount' => $validAmount,
            'signature_key' => $validSignature,
            'transaction_status' => 'settlement',
            'payment_type' => 'qris',
        ];

        $this->postJson('/api/v1/payments/midtrans-webhook', $payload)->assertOk();
        $this->postJson('/api/v1/payments/midtrans-webhook', $payload)->assertOk();

        // Loyalty points awarded once (30000 / 10000 = 3)
        $this->assertSame(3, $member->fresh()->points_balance);

        // Print jobs created once (invoice + kot)
        $this->assertSame(2, PrintJob::where('order_id', $order->id)->count());
    }

    public function test_expire_pending_orders_is_atomic_records_from_status_and_refunds_points_once(): void
    {
        $member = Customer::create([
            'name' => 'Member Expire',
            'email' => 'expire@example.com',
            'phone' => '081233334444',
            'password' => Hash::make('password123'),
            'points_balance' => 5,
        ]);

        $order = Order::create([
            'order_number' => 'ST-261224-EXP1',
            'daily_ticket_number' => '#010',
            'customer_id' => $member->id,
            'customer_name' => 'Member Expire',
            'order_status' => 'MENUNGGU_PEMBAYARAN',
            'payment_status' => 'MENUNGGU',
            'payment_method' => 'midtrans',
            'subtotal' => '30000.00',
            'points_discount' => '5000.00',
            'total' => '25000.00',
            'points_redeemed' => 5,
            'expires_at' => now()->subMinutes(5),
        ]);

        $order->payments()->create([
            'method' => 'midtrans',
            'provider' => 'midtrans',
            'amount' => '25000.00',
            'status' => 'MENUNGGU',
        ]);

        $expiredCountFirst = Order::expirePendingOrders();
        $expiredCountSecond = Order::expirePendingOrders();

        $this->assertSame(1, $expiredCountFirst);
        $this->assertSame(0, $expiredCountSecond);

        $order->refresh();
        $this->assertSame('DIBATALKAN', $order->order_status);
        $this->assertSame('GAGAL', $order->payment_status);

        // Points refunded only once: 5 + 5 = 10
        $this->assertSame(10, $member->fresh()->points_balance);

        $history = OrderStatusHistory::where('order_id', $order->id)->latest('id')->first();
        $this->assertNotNull($history);
        $this->assertSame('MENUNGGU_PEMBAYARAN', $history->from_status);
        $this->assertSame('DIBATALKAN', $history->to_status);
    }

    public function test_daily_ticket_number_is_monotonic_past_single_digits(): void
    {
        $category = Category::create(['name' => 'Coffee', 'slug' => 'coffee-ticket', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Espresso',
            'slug' => 'espresso-ticket',
            'item_type' => 'drink',
            'price' => '15000.00',
            'is_active' => true,
            'is_available' => true,
        ]);

        Order::create([
            'order_number' => 'ST-261224-T09',
            'daily_ticket_number' => '#009',
            'customer_name' => 'Pelanggan 9',
            'order_status' => 'SELESAI',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'cash',
            'subtotal' => '15000.00',
            'total' => '15000.00',
        ]);

        Order::create([
            'order_number' => 'ST-261224-T10',
            'daily_ticket_number' => '#010',
            'customer_name' => 'Pelanggan 10',
            'order_status' => 'SELESAI',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'cash',
            'subtotal' => '15000.00',
            'total' => '15000.00',
        ]);

        $response = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Pelanggan 11',
            'guest_device_token' => 'device-ticket-11',
            'payment_method' => 'cash',
            'items' => [
                ['product_id' => $product->id, 'quantity' => 1],
            ],
        ]);

        $response->assertCreated()
            ->assertJsonPath('order.daily_ticket_number', '#011');
    }

    public function test_unauthenticated_and_method_errors_return_friendly_indonesian_messages(): void
    {
        $this->getJson('/api/v1/admin/dashboard')
            ->assertStatus(401)
            ->assertJson([
                'message' => 'Sesi masuk Anda telah berakhir. Silakan masuk kembali.',
            ]);

        $this->deleteJson('/api/v1/menu')
            ->assertStatus(405)
            ->assertJson([
                'message' => 'Permintaan tidak dapat diproses oleh sistem.',
            ]);
    }

    public function test_walkin_cashier_order_cannot_be_completed_publicly_by_customer_name_only(): void
    {
        $cashier = User::create([
            'name' => 'Kasir Test',
            'email' => 'kasir.walkin@satuang.id',
            'password' => Hash::make('password123'),
            'role' => 'cashier',
            'is_active' => true,
        ]);

        $order = Order::create([
            'order_number' => 'ST-261224-WLK1',
            'daily_ticket_number' => '#012',
            'user_id' => $cashier->id,
            'customer_name' => 'Walkin Guest',
            'order_status' => 'SIAP_DIAMBIL',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'cash',
            'subtotal' => '20000.00',
            'total' => '20000.00',
        ]);

        $this->postJson("/api/v1/orders/{$order->order_number}/complete", [
            'customer_name' => 'Walkin Guest',
        ])->assertStatus(403);
    }

    public function test_sync_payment_requires_ownership_and_blocks_idor(): void
    {
        $order = Order::create([
            'order_number' => 'ST-261224-IDOR1',
            'customer_name' => 'Owner Tamu',
            'customer_phone' => '081277778888',
            'guest_device_token' => 'owner-device-token',
            'order_status' => 'MENUNGGU_PEMBAYARAN',
            'payment_status' => 'MENUNGGU',
            'payment_method' => 'midtrans',
            'subtotal' => '25000.00',
            'total' => '25000.00',
        ]);

        $order->payments()->create([
            'method' => 'midtrans',
            'provider' => 'midtrans',
            'status' => 'MENUNGGU',
            'amount' => '25000.00',
        ]);

        // Strangers or wrong device tokens are blocked with 403
        $this->postJson("/api/v1/orders/{$order->order_number}/sync-payment")
            ->assertStatus(403);

        $this->postJson("/api/v1/orders/{$order->order_number}/sync-payment", [
            'device_token' => 'attacker-device-token',
        ])->assertStatus(403);

        Http::fake([
            'https://api.sandbox.midtrans.com/v2/ST-261224-IDOR1/status' => Http::response([
                'status_code' => '200',
                'order_id' => 'ST-261224-IDOR1',
                'gross_amount' => '25000.00',
                'payment_type' => 'qris',
                'transaction_status' => 'settlement',
                'fraud_status' => 'accept',
            ], 200),
        ]);

        $this->postJson("/api/v1/orders/{$order->order_number}/sync-payment", [
            'device_token' => 'owner-device-token',
        ])->assertOk()
            ->assertJsonPath('order.payment_status', 'BERHASIL');
    }

    public function test_zero_total_online_order_auto_confirms_without_calling_midtrans(): void
    {
        $category = Category::create(['name' => 'Coffee', 'slug' => 'coffee-zero', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Kopi Gratis Promo',
            'slug' => 'kopi-gratis-promo',
            'item_type' => 'drink',
            'price' => '25000.00',
            'is_active' => true,
            'is_available' => true,
        ]);

        Promotion::create([
            'code' => 'GRATIS100',
            'name' => 'Gratis 100%',
            'discount_type' => 'percent',
            'discount_value' => 100,
            'min_spend' => 0,
            'is_active' => true,
        ]);

        Http::fake(); // Fail or ensure no HTTP request is sent

        $response = $this->postJson('/api/v1/orders', [
            'customer_name' => 'Pelanggan Gratis',
            'guest_device_token' => 'device-zero-1',
            'payment_method' => 'midtrans',
            'promo_code' => 'GRATIS100',
            'items' => [
                ['product_id' => $product->id, 'quantity' => 1],
            ],
        ]);

        $response->assertCreated()
            ->assertJsonPath('order.order_status', 'PESANAN_DITERIMA')
            ->assertJsonPath('order.payment_status', 'BERHASIL')
            ->assertJsonPath('order.total', '0.00');

        Http::assertNothingSent();
    }

    public function test_expired_cash_order_confirmation_commits_cancellation_and_point_refund(): void
    {
        $cashier = User::create([
            'name' => 'Kasir Expire',
            'email' => 'kasir.exp@satuang.id',
            'password' => Hash::make('password123'),
            'role' => 'cashier',
            'is_active' => true,
        ]);

        $member = Customer::create([
            'name' => 'Member Cash Expire',
            'email' => 'member.cash.exp@example.com',
            'phone' => '081255556666',
            'password' => Hash::make('password123'),
            'points_balance' => 5,
        ]);

        $order = Order::create([
            'order_number' => 'ST-261224-CASHEXP',
            'daily_ticket_number' => '#014',
            'customer_id' => $member->id,
            'customer_name' => 'Member Cash Expire',
            'order_status' => 'MENUNGGU_PEMBAYARAN',
            'payment_status' => 'MENUNGGU',
            'payment_method' => 'cash',
            'subtotal' => '25000.00',
            'points_discount' => '5000.00',
            'total' => '20000.00',
            'points_redeemed' => 5,
            'expires_at' => now()->subMinutes(5),
        ]);

        $order->payments()->create([
            'method' => 'cash',
            'status' => 'MENUNGGU',
            'amount' => '20000.00',
        ]);

        Sanctum::actingAs($cashier, ['*']);

        $this->postJson("/api/v1/cashier/orders/{$order->order_number}/confirm-payment")
            ->assertStatus(409);

        $order->refresh();
        $this->assertSame('DIBATALKAN', $order->order_status);
        $this->assertSame('GAGAL', $order->payment_status);
        $this->assertSame(10, $member->fresh()->points_balance);
    }

    public function test_late_expire_webhook_cannot_overwrite_already_paid_order(): void
    {
        $order = Order::create([
            'order_number' => 'ST-261224-PAID1',
            'customer_name' => 'Sudah Bayar',
            'order_status' => 'PESANAN_DITERIMA',
            'payment_status' => 'BERHASIL',
            'payment_method' => 'midtrans',
            'subtotal' => '30000.00',
            'total' => '30000.00',
        ]);

        $order->payments()->create([
            'method' => 'midtrans',
            'provider' => 'midtrans',
            'status' => 'BERHASIL',
            'amount' => '30000.00',
        ]);

        $grossAmount = '30000.00';
        $serverKey = 'SB-Mid-server-test-secret-key-123';
        $signature = hash('sha512', $order->order_number . '202' . $grossAmount . $serverKey);

        $this->postJson('/api/v1/payments/midtrans-webhook', [
            'order_id' => $order->order_number,
            'status_code' => '202',
            'gross_amount' => $grossAmount,
            'signature_key' => $signature,
            'transaction_status' => 'expire',
        ])->assertOk()
            ->assertJsonPath('order_status', 'PESANAN_DITERIMA')
            ->assertJsonPath('payment_status', 'BERHASIL');
    }

    public function test_promotion_code_is_normalized_before_unique_validation(): void
    {
        $admin = User::create([
            'name' => 'Admin Promo',
            'email' => 'admin.promo@satuang.id',
            'password' => Hash::make('password123'),
            'role' => 'admin',
            'is_active' => true,
        ]);

        Sanctum::actingAs($admin, ['*']);

        $this->postJson('/api/v1/admin/promotions', [
            'code' => '  kopi10 ',
            'name' => 'Diskon Kopi',
            'discount_type' => 'percent',
            'discount_value' => 10,
        ])->assertCreated()
            ->assertJsonPath('promotion.code', 'KOPI10');

        // Lowercase duplicate must return 422 validation error instead of DB 500
        $this->postJson('/api/v1/admin/promotions', [
            'code' => 'kopi10',
            'name' => 'Duplikat Promo',
            'discount_type' => 'percent',
            'discount_value' => 10,
        ])->assertStatus(422);
    }

    public function test_production_seeders_do_not_create_default_password_staff_when_env_unset(): void
    {
        Config::set('services.admin_seed.password', '');
        Config::set('services.cashier_seed.password', '');
        app()->detectEnvironment(fn () => 'production');

        try {
            (new AdminUserSeeder())->run();
            (new CashierUserSeeder())->run();
        } finally {
            app()->detectEnvironment(fn () => 'testing');
        }

        $this->assertDatabaseMissing('users', ['email' => 'admin@satuang.test']);
        $this->assertDatabaseMissing('users', ['email' => 'kasir@satuang.test']);
    }
}
