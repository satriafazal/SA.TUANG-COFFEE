<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Order;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class PaymentWebhookController extends Controller
{
    public function handle(Request $request): JsonResponse
    {
        $orderId = (string) $request->input('order_id');
        $statusCode = (string) $request->input('status_code');
        $grossAmount = (string) $request->input('gross_amount');
        $serverKey = (string) config('services.midtrans.server_key', '');
        $signatureKey = (string) $request->input('signature_key');

        // Fail closed if server key is not configured outside local/testing
        if ($serverKey === '' && !app()->environment(['local', 'testing'])) {
            Log::error('Midtrans Webhook rejected: MIDTRANS_SERVER_KEY is empty in non-local environment.');

            return response()->json(['message' => 'Konfigurasi webhook pembayaran belum aktif.'], 503);
        }

        // Verify SHA512 signature whenever server key is configured
        if ($serverKey !== '') {
            $expectedSignature = hash('sha512', $orderId . $statusCode . $grossAmount . $serverKey);
            if (!hash_equals($expectedSignature, $signatureKey)) {
                Log::warning('Midtrans Webhook: Invalid signature', [
                    'order_id' => $orderId,
                    'received' => $signatureKey,
                ]);

                return response()->json(['message' => 'Signature key tidak valid.'], 403);
            }
        }

        $transactionStatus = (string) $request->input('transaction_status');
        $fraudStatus = (string) $request->input('fraud_status');
        $paymentType = (string) $request->input('payment_type', 'online');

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

        $result = DB::transaction(function () use ($orderId, $grossAmount, $isPaid, $isFailed, $transactionStatus, $paymentType, $request) {
            $order = Order::with('payments')->where('order_number', $orderId)->lockForUpdate()->first();
            if (!$order) {
                return ['status' => 404, 'payload' => ['message' => 'Pesanan tidak ditemukan.']];
            }

            if ($grossAmount !== '' && (int) round((float) $grossAmount) !== (int) round((float) $order->total)) {
                Log::warning('Midtrans Webhook: Amount mismatch', [
                    'order_id' => $orderId,
                    'expected' => (float) $order->total,
                    'received' => $grossAmount,
                ]);

                return ['status' => 422, 'payload' => ['message' => 'Nominal pembayaran tidak cocok dengan total pesanan.']];
            }

            $now = now();
            $payment = $order->payments()->where('provider', 'midtrans')->latest()->first()
                ?: $order->payments()->first();

            if ($isPaid) {
                if ($order->payment_status !== 'BERHASIL') {
                    $previousStatus = $order->order_status;
                    $snapshot = $order->pricing_snapshot ?? [];

                    if (
                        $previousStatus === 'DIBATALKAN'
                        && $order->points_redeemed > 0
                        && $order->customer_id
                        && !empty($snapshot['loyalty']['points_refunded'])
                    ) {
                        $customer = Customer::query()->whereKey($order->customer_id)->lockForUpdate()->first();
                        if ($customer && $customer->points_balance >= $order->points_redeemed) {
                            $customer->decrement('points_balance', $order->points_redeemed);
                            $snapshot['loyalty']['points_refunded'] = false;
                            $order->update(['pricing_snapshot' => $snapshot]);
                        }
                    }

                    $order->update([
                        'payment_status' => 'BERHASIL',
                        'order_status' => 'PESANAN_DITERIMA',
                        'confirmed_at' => $now,
                        'expires_at' => null,
                    ]);

                    if ($payment) {
                        $payment->update([
                            'status' => 'BERHASIL',
                            'verified_at' => $now,
                            'provider_metadata' => $request->all(),
                        ]);
                    }

                    if ($order->customer_id && ($customer = Customer::query()->whereKey($order->customer_id)->lockForUpdate()->first())) {
                        $earnedPoints = app(\App\Services\Loyalty\LoyaltyService::class)->calculateEarnedPoints((float) $order->total);
                        if ($earnedPoints > 0) {
                            $customer->increment('points_balance', $earnedPoints);
                        }
                    }

                    $order->statusHistory()->create([
                        'from_status' => $previousStatus,
                        'to_status' => 'PESANAN_DITERIMA',
                        'reason' => "Pembayaran online Midtrans berhasil ({$paymentType}).",
                    ]);

                    $order->printJobs()->createMany([
                        ['document_type' => 'invoice', 'destination' => 'cashier', 'status' => 'MENUNGGU'],
                        ['document_type' => 'kot', 'destination' => 'kitchen_bar', 'status' => 'MENUNGGU'],
                    ]);
                }
            } elseif ($isFailed) {
                if ($order->payment_status !== 'BERHASIL' && $order->order_status !== 'DIBATALKAN') {
                    $previousStatus = $order->order_status;
                    $order->update([
                        'payment_status' => 'GAGAL',
                        'order_status' => 'DIBATALKAN',
                        'cancelled_at' => $now,
                    ]);
                    $refunded = $order->refundRedeemedPointsIfCancelled($previousStatus, "Pembayaran Midtrans {$transactionStatus}.");

                    if ($payment) {
                        $payment->update([
                            'status' => $transactionStatus === 'expire' ? 'KADALUARSA' : 'GAGAL',
                            'provider_metadata' => $request->all(),
                        ]);
                    }

                    if (!$refunded) {
                        $order->statusHistory()->create([
                            'from_status' => $previousStatus,
                            'to_status' => 'DIBATALKAN',
                            'reason' => "Pembayaran Midtrans {$transactionStatus}.",
                        ]);
                    }
                }
            }

            $fresh = $order->fresh();

            return [
                'status' => 200,
                'payload' => [
                    'message' => 'Notifikasi Midtrans berhasil diproses.',
                    'order_status' => $fresh?->order_status,
                    'payment_status' => $fresh?->payment_status,
                ],
            ];
        }, 3);

        return response()->json($result['payload'], $result['status']);
    }
}

