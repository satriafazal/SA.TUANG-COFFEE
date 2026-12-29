<?php

namespace App\Services\Payments;

use App\Models\Customer;
use App\Models\Order;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class MidtransSnapService
{
    protected string $serverKey;
    protected string $clientKey;
    protected bool $isProduction;
    protected string $snapUrl;

    public function __construct()
    {
        $this->serverKey = config('services.midtrans.server_key', '');
        $this->clientKey = config('services.midtrans.client_key', '');
        $this->isProduction = (bool) config('services.midtrans.is_production', false);
        $this->snapUrl = $this->isProduction
            ? 'https://app.midtrans.com/snap/v1/transactions'
            : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
    }

    public function createSnapTransaction(Order $order): array
    {
        $grossAmount = (int) round((float) $order->total);

        // Build item details
        $itemDetails = [];
        $itemsSum = 0;

        foreach ($order->items as $item) {
            $price = (int) round((float) $item->unit_price);
            $qty = (int) $item->quantity;
            $itemsSum += ($price * $qty);
            $itemDetails[] = [
                'id' => $item->product_id ? 'P-'.$item->product_id : 'B-'.$item->bundle_id,
                'price' => $price,
                'quantity' => $qty,
                'name' => mb_substr($item->product_name_snapshot, 0, 50),
            ];
        }

        if ((float) $order->discount_total > 0) {
            $discount = (int) round((float) $order->discount_total);
            $itemsSum -= $discount;
            $itemDetails[] = [
                'id' => 'PROMO-DISCOUNT',
                'price' => -$discount,
                'quantity' => 1,
                'name' => 'Potongan Promo',
            ];
        }

        // Midtrans requires exact match: sum(item_details) === gross_amount
        $payloadItems = ($itemsSum === $grossAmount) ? $itemDetails : null;

        $params = [
            'transaction_details' => [
                'order_id' => $order->order_number,
                'gross_amount' => $grossAmount,
            ],
            'customer_details' => [
                'first_name' => $order->customer_name,
                'phone' => $order->customer_phone ?: '',
            ],
            'enabled_payments' => [
                'qris', 'gopay', 'shopeepay', 'other_qris',
                'bca_va', 'bni_va', 'bri_va', 'echannel', 'permata_va', 'other_va',
            ],
            'expiry' => [
                'unit' => 'minute',
                'duration' => 15,
            ],
        ];

        if ($payloadItems !== null) {
            $params['item_details'] = $payloadItems;
        }

        // In testing environment or if server key is empty, return a mock token
        if (app()->environment('testing') && !Http::recorded()) {
            return [
                'token' => 'mock-snap-token-'.$order->order_number,
                'redirect_url' => 'https://app.sandbox.midtrans.com/snap/v2/vtweb/mock-'.$order->order_number,
            ];
        }

        if (empty($this->serverKey)) {
            if (!app()->environment(['local', 'testing'])) {
                Log::error('MidtransSnapService: MIDTRANS_SERVER_KEY is missing in production.');
                throw ValidationException::withMessages([
                    'payment_method' => 'Gateway pembayaran online belum dikonfigurasi. Silakan gunakan pembayaran tunai di kasir.',
                ]);
            }

            return [
                'token' => 'mock-snap-token-'.$order->order_number,
                'redirect_url' => 'https://app.sandbox.midtrans.com/snap/v2/vtweb/mock-'.$order->order_number,
            ];
        }

        try {
            $response = Http::withHeaders([
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
                'Authorization' => 'Basic ' . base64_encode($this->serverKey . ':'),
            ])->timeout(10)->post($this->snapUrl, $params);

            if ($response->successful()) {
                $body = $response->json();
                return [
                    'token' => $body['token'] ?? null,
                    'redirect_url' => $body['redirect_url'] ?? null,
                ];
            }

            Log::error('Midtrans Snap Error: ' . $response->body());
            throw ValidationException::withMessages([
                'payment_method' => 'Layanan pembayaran online sedang mengalami kendala. Silakan coba beberapa saat lagi atau pilih pembayaran tunai di kasir.',
            ]);
        } catch (\Exception $e) {
            if ($e instanceof ValidationException) {
                throw $e;
            }
            Log::error('Midtrans Exception: ' . $e->getMessage());
            throw ValidationException::withMessages([
                'payment_method' => 'Terjadi kendala saat menghubungi gateway Midtrans. Silakan gunakan pembayaran tunai di kasir.',
            ]);
        }
    }

    public function getTransactionStatus(string $orderNumber): ?array
    {
        if (empty($this->serverKey)) {
            return null;
        }

        $statusUrl = $this->isProduction
            ? "https://api.midtrans.com/v2/{$orderNumber}/status"
            : "https://api.sandbox.midtrans.com/v2/{$orderNumber}/status";

        try {
            $response = Http::withHeaders([
                'Accept' => 'application/json',
                'Authorization' => 'Basic ' . base64_encode($this->serverKey . ':'),
            ])->timeout(6)->get($statusUrl);

            if ($response->successful()) {
                return $response->json();
            }
        } catch (\Exception $e) {
            Log::warning('Midtrans check status exception: ' . $e->getMessage());
        }

        return null;
    }

    public function cancelTransaction(string $orderNumber): bool
    {
        if (empty($this->serverKey)) {
            return false;
        }

        $cancelUrl = $this->isProduction
            ? "https://api.midtrans.com/v2/{$orderNumber}/cancel"
            : "https://api.sandbox.midtrans.com/v2/{$orderNumber}/cancel";

        try {
            $response = Http::withHeaders([
                'Accept' => 'application/json',
                'Authorization' => 'Basic ' . base64_encode($this->serverKey . ':'),
            ])->timeout(5)->post($cancelUrl);

            return $response->successful();
        } catch (\Exception $e) {
            Log::warning('Midtrans cancel transaction exception: ' . $e->getMessage());

            return false;
        }
    }

    public function syncOrderStatus(Order $order): bool
    {
        $statusData = $this->getTransactionStatus($order->order_number);
        if (!$statusData) {
            return false;
        }

        $transactionStatus = (string) ($statusData['transaction_status'] ?? '');
        $fraudStatus = (string) ($statusData['fraud_status'] ?? '');
        $paymentType = (string) ($statusData['payment_type'] ?? 'online');

        $isPaid = false;
        $isFailed = false;

        if ($transactionStatus === 'capture') {
            if ($fraudStatus === 'accept') {
                $isPaid = true;
            }
        } elseif ($transactionStatus === 'settlement') {
            $isPaid = true;
        } elseif (in_array($transactionStatus, ['cancel', 'deny', 'expire'], true)) {
            $isFailed = true;
        }

        if (isset($statusData['gross_amount']) && (int) round((float) $statusData['gross_amount']) !== (int) round((float) $order->total)) {
            Log::warning('Midtrans sync amount mismatch', [
                'order_number' => $order->order_number,
                'expected' => (float) $order->total,
                'received' => $statusData['gross_amount'],
            ]);

            return false;
        }

        if (!$isPaid && !$isFailed) {
            return false;
        }

        return DB::transaction(function () use ($order, $statusData, $isPaid, $isFailed, $transactionStatus, $paymentType): bool {
            $lockedOrder = Order::query()->whereKey($order->id)->lockForUpdate()->first();
            if (!$lockedOrder) {
                return false;
            }

            if ($isPaid && $lockedOrder->payment_status !== 'BERHASIL') {
                $now = now();
                $previousStatus = $lockedOrder->order_status;
                $snapshot = $lockedOrder->pricing_snapshot ?? [];

                // If order was cancelled & points were already refunded, try re-deducting atomically on late settlement
                if (
                    $previousStatus === 'DIBATALKAN'
                    && $lockedOrder->points_redeemed > 0
                    && $lockedOrder->customer_id
                    && !empty($snapshot['loyalty']['points_refunded'])
                ) {
                    $customer = Customer::query()->whereKey($lockedOrder->customer_id)->lockForUpdate()->first();
                    if ($customer && $customer->points_balance >= $lockedOrder->points_redeemed) {
                        $customer->decrement('points_balance', $lockedOrder->points_redeemed);
                        $snapshot['loyalty']['points_refunded'] = false;
                        $lockedOrder->update(['pricing_snapshot' => $snapshot]);
                    }
                }

                $lockedOrder->update([
                    'payment_status' => 'BERHASIL',
                    'order_status' => 'PESANAN_DITERIMA',
                    'confirmed_at' => $now,
                    'expires_at' => null,
                ]);

                $payment = $lockedOrder->payments()->where('provider', 'midtrans')->latest()->first()
                    ?: $lockedOrder->payments()->first();
                if ($payment) {
                    $payment->update([
                        'status' => 'BERHASIL',
                        'verified_at' => $now,
                        'provider_metadata' => $statusData,
                    ]);
                }

                if ($lockedOrder->customer_id && ($customer = Customer::query()->whereKey($lockedOrder->customer_id)->lockForUpdate()->first())) {
                    $earnedPoints = app(\App\Services\Loyalty\LoyaltyService::class)->calculateEarnedPoints((float) $lockedOrder->total);
                    if ($earnedPoints > 0) {
                        $customer->increment('points_balance', $earnedPoints);
                    }
                }

                $lockedOrder->statusHistory()->create([
                    'from_status' => $previousStatus,
                    'to_status' => 'PESANAN_DITERIMA',
                    'reason' => "Sinkronisasi Midtrans berhasil ({$paymentType}).",
                ]);

                $lockedOrder->printJobs()->createMany([
                    ['document_type' => 'invoice', 'destination' => 'cashier', 'status' => 'MENUNGGU'],
                    ['document_type' => 'kot', 'destination' => 'kitchen_bar', 'status' => 'MENUNGGU'],
                ]);

                return true;
            }

            if ($isFailed && $lockedOrder->payment_status !== 'BERHASIL' && $lockedOrder->order_status !== 'DIBATALKAN') {
                $now = now();
                $previousStatus = $lockedOrder->order_status;
                $lockedOrder->update([
                    'payment_status' => 'GAGAL',
                    'order_status' => 'DIBATALKAN',
                    'cancelled_at' => $now,
                ]);
                $refunded = $lockedOrder->refundRedeemedPointsIfCancelled($previousStatus, "Pembayaran Midtrans {$transactionStatus}.");

                $payment = $lockedOrder->payments()->where('provider', 'midtrans')->latest()->first()
                    ?: $lockedOrder->payments()->first();
                if ($payment) {
                    $payment->update([
                        'status' => $transactionStatus === 'expire' ? 'KADALUARSA' : 'GAGAL',
                        'provider_metadata' => $statusData,
                    ]);
                }

                if (!$refunded) {
                    $lockedOrder->statusHistory()->create([
                        'from_status' => $previousStatus,
                        'to_status' => 'DIBATALKAN',
                        'reason' => "Sinkronisasi Midtrans {$transactionStatus}.",
                    ]);
                }

                return true;
            }

            return false;
        }, 3);
    }
}

