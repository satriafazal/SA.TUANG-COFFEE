<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Promotion;
use App\Services\Orders\CreateOrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

class OrderController extends Controller
{
    public function validatePromo(Request $request): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:50'],
            'subtotal' => ['required', 'numeric', 'min:0'],
        ]);

        $code = Str::upper(trim($data['code']));
        /** @var Promotion|null $promo */
        $promo = Promotion::query()->where('code', $code)->where('is_active', true)->first();
        if (!$promo) {
            return response()->json([
                'valid' => false,
                'message' => 'Kode promo tidak ditemukan atau sudah tidak aktif.',
            ], 422);
        }

        $now = now();
        if ($promo->starts_at && $now->lt($promo->starts_at)) {
            return response()->json([
                'valid' => false,
                'message' => 'Promo ini belum mulai berlaku.',
            ], 422);
        }
        if ($promo->ends_at && $now->gt($promo->ends_at)) {
            return response()->json([
                'valid' => false,
                'message' => 'Masa berlaku promo ini sudah berakhir.',
            ], 422);
        }

        $subtotal = (float) $data['subtotal'];
        $minSpend = (float) $promo->min_spend;
        if ($subtotal < $minSpend) {
            return response()->json([
                'valid' => false,
                'message' => 'Minimal belanja untuk promo ini adalah Rp '.number_format($minSpend, 0, ',', '.').'.',
            ], 422);
        }

        if ($promo->discount_type === 'percent') {
            $discountAmount = round($subtotal * ((float) $promo->discount_value / 100));
            if ($promo->max_discount !== null && (float) $promo->max_discount > 0) {
                $discountAmount = min($discountAmount, (float) $promo->max_discount);
            }
        } else {
            $discountAmount = (float) $promo->discount_value;
        }

        $discountAmount = min($discountAmount, $subtotal);

        return response()->json([
            'valid' => true,
            'promo' => [
                'id' => $promo->id,
                'code' => $promo->code,
                'name' => $promo->name,
                'discount_type' => $promo->discount_type,
                'discount_value' => (float) $promo->discount_value,
                'min_spend' => (float) $promo->min_spend,
                'max_discount' => $promo->max_discount !== null ? (float) $promo->max_discount : null,
            ],
            'discount_amount' => $discountAmount,
            'discount_amount_formatted' => 'Rp '.number_format($discountAmount, 0, ',', '.'),
            'message' => "Kode promo {$promo->code} berhasil diterapkan!",
        ]);
    }

    public function store(Request $request, CreateOrderService $service): JsonResponse
    {
        $request->merge([
            'customer_name' => trim((string) $request->input('customer_name', '')),
        ]);

        $data = $request->validate([
            'customer_name' => ['required', 'string', 'max:160'],
            'customer_phone' => ['nullable', 'string', 'max:32'],
            'guest_device_token' => ['nullable', 'string', 'max:96'],
            'payment_method' => ['required', 'string', 'in:cash,va,qris,midtrans'],
            'promo_code' => ['nullable', 'string', 'max:50'],
            'points_redeemed' => ['nullable', 'integer', 'min:0'],
            'items' => ['required', 'array', 'min:1', 'max:30'],
            'items.*.product_id' => ['nullable', 'required_without:items.*.bundle_id', 'integer', 'exists:products,id'],
            'items.*.bundle_id' => ['nullable', 'required_without:items.*.product_id', 'integer', 'exists:bundles,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:30'],
            'items.*.special_instructions' => ['nullable', 'string', 'max:500'],
            'items.*.selected_options' => ['nullable', 'array'],
            'items.*.selected_options.*' => ['required', 'string', 'max:60'],
            'items.*.addon_ids' => ['nullable', 'array', 'max:20'],
            'items.*.addon_ids.*' => ['required', 'integer', 'exists:addons,id'],
        ], [
            'customer_name.required' => 'Nama pemesan wajib diisi.',
        ]);
        $data['customer_name'] = trim($data['customer_name']);
        $data['customer_phone'] = Order::normalizeIndonesianPhone($data['customer_phone'] ?? null);
        $data['payment_method'] = Str::lower($data['payment_method']);

        $user = auth('sanctum')->user();
        if ($user instanceof \App\Models\Customer) {
            $data['customer_id'] = $user->id;
            $data['guest_device_token'] = null;
        }

        $idempotencyKey = $request->header('Idempotency-Key');
        if ($idempotencyKey !== null && (strlen($idempotencyKey) > 96 || trim($idempotencyKey) === '')) {
            return response()->json(['message' => 'Header Idempotency-Key tidak valid.'], 422);
        }

        $order = $service->create($data, $idempotencyKey);

        $message = $order->payment_method === 'cash'
            ? 'Pesanan tercatat. Pembayaran Cash perlu dikonfirmasi kasir.'
            : 'Pesanan tercatat. Silakan selesaikan pembayaran online.';

        return response()->json([
            'order' => $order,
            'message' => $message,
        ], 201);
    }

    public function myOrders(Request $request): JsonResponse
    {
        $deviceToken = $request->query('device_token') ?: $request->header('X-Device-Token');
        $user = auth('sanctum')->user();
        $customerId = $user instanceof \App\Models\Customer ? $user->id : null;

        if (!$deviceToken && !$customerId) {
            return response()->json(['orders' => []]);
        }

        Order::expirePendingOrders();

        // Auto-sync any pending online orders with Midtrans
        $pendingOnlineOrders = Order::query()
            ->when($customerId, function ($query) use ($customerId) {
                $query->where('customer_id', $customerId);
            }, function ($query) use ($deviceToken) {
                $query->whereNull('customer_id')
                    ->where('guest_device_token', $deviceToken)
                    ->whereBetween('created_at', Order::wibDayRange());
            })
            ->where('payment_status', 'MENUNGGU')
            ->whereIn('payment_method', ['midtrans', 'qris', 'va'])
            ->limit(3)
            ->get();

        if ($pendingOnlineOrders->isNotEmpty()) {
            $snapService = app(\App\Services\Payments\MidtransSnapService::class);
            foreach ($pendingOnlineOrders as $pendingOrder) {
                $snapService->syncOrderStatus($pendingOrder);
            }
        }

        $orders = \App\Models\Order::query()
            ->when($customerId, function ($query) use ($customerId) {
                $query->where('customer_id', $customerId);
            }, function ($query) use ($deviceToken) {
                $query->whereNull('customer_id')
                    ->where('guest_device_token', $deviceToken)
                    ->whereBetween('created_at', Order::wibDayRange());
            })
            ->with(['items', 'payments', 'latestCancellation'])
            ->latest()
            ->limit(30)
            ->get();

        return response()->json(['orders' => $orders]);
    }

    public function complete(Request $request, string $orderNumber): JsonResponse
    {
        $deviceToken = $request->input('device_token') ?: $request->header('X-Device-Token');
        $user = auth('sanctum')->user();
        $customerId = $user instanceof Customer ? $user->id : null;

        $order = DB::transaction(function () use ($request, $orderNumber, $customerId, $deviceToken): Order {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();

            $isOwner = false;
            $authorizedByNameOnly = false;
            if ($customerId && $order->customer_id === $customerId) {
                $isOwner = true;
            } elseif (!$order->customer_id && $deviceToken && $order->guest_device_token === $deviceToken) {
                $isOwner = true;
            } elseif (
                !$order->user_id
                && $request->filled('customer_name')
                && strcasecmp(trim((string) $order->customer_name), trim((string) $request->input('customer_name'))) === 0
            ) {
                $isOwner = true;
                $authorizedByNameOnly = true;
            }

            if (!$isOwner) {
                throw new AccessDeniedHttpException('Anda tidak memiliki akses untuk menyelesaikan pesanan ini.');
            }

            if ($order->order_status !== 'SIAP_DIAMBIL') {
                throw new ConflictHttpException('Pesanan hanya dapat diselesaikan setelah status Siap Diambil.');
            }

            $now = now();
            $order->update([
                'order_status' => 'SELESAI',
                'completed_at' => $now,
            ]);

            $order->statusHistory()->create([
                'from_status' => 'SIAP_DIAMBIL',
                'to_status' => 'SELESAI',
                'reason' => 'Pelanggan telah mengambil pesanan.',
            ]);

            $loaded = $order->load(['items', 'payments']);
            if ($authorizedByNameOnly) {
                $loaded->makeHidden(['guest_device_token', 'customer_phone']);
            }

            return $loaded;
        }, 3);

        return response()->json([
            'order' => $order,
            'message' => 'Pesanan berhasil diselesaikan. Terima kasih telah memesan di SA.TUANG COFFEE!',
        ]);
    }

    public function cancel(Request $request, string $orderNumber): JsonResponse
    {
        $deviceToken = $request->input('device_token') ?: $request->header('X-Device-Token');
        $user = auth('sanctum')->user();
        $customerId = $user instanceof Customer ? $user->id : null;

        $existing = Order::where('order_number', $orderNumber)->firstOrFail();

        $isInitialOwner = ($customerId && $existing->customer_id === $customerId)
            || (
                !$existing->customer_id
                && $existing->guest_device_token
                && $deviceToken
                && hash_equals((string) $existing->guest_device_token, (string) $deviceToken)
            );

        if (!$isInitialOwner) {
            throw new AccessDeniedHttpException('Anda tidak memiliki akses untuk membatalkan pesanan ini.');
        }

        if (
            in_array($existing->payment_method, ['midtrans', 'qris', 'va'], true)
            && $existing->order_status === 'MENUNGGU_PEMBAYARAN'
            && $existing->payment_status === 'MENUNGGU'
        ) {
            app(\App\Services\Payments\MidtransSnapService::class)->syncOrderStatus($existing);
        }

        $order = DB::transaction(function () use ($orderNumber, $customerId, $deviceToken): Order {
            $order = Order::where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();

            $isOwner = ($customerId && $order->customer_id === $customerId)
                || (
                    !$order->customer_id
                    && $order->guest_device_token
                    && $deviceToken
                    && hash_equals((string) $order->guest_device_token, (string) $deviceToken)
                );

            if (!$isOwner) {
                throw new AccessDeniedHttpException('Anda tidak memiliki akses untuk membatalkan pesanan ini.');
            }

            if ($order->order_status === 'DIBATALKAN') {
                throw new ConflictHttpException('Pesanan ini sudah dibatalkan sebelumnya.');
            }

            if (
                $order->payment_status === 'BERHASIL'
                || $order->order_status !== 'MENUNGGU_PEMBAYARAN'
                || $order->payment_status !== 'MENUNGGU'
            ) {
                throw new ConflictHttpException('Pesanan yang sudah dibayar atau sedang diproses tidak dapat dibatalkan.');
            }

            $previousStatus = $order->order_status;
            $now = now();

            $order->update([
                'order_status' => 'DIBATALKAN',
                'payment_status' => 'GAGAL',
                'cancelled_at' => $now,
                'expires_at' => null,
            ]);

            $order->payments()->where('status', 'MENUNGGU')->update([
                'status' => 'GAGAL',
            ]);

            $refunded = $order->refundRedeemedPointsIfCancelled(
                $previousStatus,
                'Dibatalkan oleh pelanggan sebelum pembayaran.'
            );
            if (!$refunded) {
                $order->statusHistory()->create([
                    'from_status' => $previousStatus,
                    'to_status' => 'DIBATALKAN',
                    'reason' => 'Dibatalkan oleh pelanggan sebelum pembayaran.',
                ]);
            }

            return $order->load(['items', 'payments', 'latestCancellation']);
        }, 3);

        if (in_array($order->payment_method, ['midtrans', 'qris', 'va'], true)) {
            app(\App\Services\Payments\MidtransSnapService::class)->cancelTransaction($order->order_number);
        }

        $message = $order->points_redeemed > 0
            ? "Pesanan {$order->order_number} berhasil dibatalkan. {$order->points_redeemed} poin Anda telah dikembalikan."
            : "Pesanan {$order->order_number} berhasil dibatalkan.";

        return response()->json([
            'order' => $order,
            'message' => $message,
        ]);
    }

    public function syncPayment(Request $request, string $orderNumber): JsonResponse
    {
        $order = Order::with(['items', 'payments'])->where('order_number', $orderNumber)->first();
        if (!$order) {
            return response()->json(['message' => 'Pesanan tidak ditemukan.'], 404);
        }

        $deviceToken = $request->input('device_token') ?: $request->header('X-Device-Token');
        $user = auth('sanctum')->user();
        $customerId = $user instanceof Customer ? $user->id : null;

        $isOwner = false;
        $authorizedByNameOnly = false;
        if ($customerId && $order->customer_id === $customerId) {
            $isOwner = true;
        } elseif (!$order->customer_id && $order->guest_device_token && $deviceToken && $order->guest_device_token === $deviceToken) {
            $isOwner = true;
        } elseif (
            !$order->user_id
            && $request->filled('customer_name')
            && strcasecmp(trim((string) $order->customer_name), trim((string) $request->input('customer_name'))) === 0
        ) {
            $isOwner = true;
            $authorizedByNameOnly = true;
        }

        if (!$isOwner) {
            throw new AccessDeniedHttpException('Anda tidak memiliki izin untuk memeriksa status pembayaran pesanan ini.');
        }

        $snapService = app(\App\Services\Payments\MidtransSnapService::class);
        $updated = $snapService->syncOrderStatus($order);

        $freshOrder = $order->fresh()->load(['items', 'payments', 'latestCancellation']);
        if ($authorizedByNameOnly) {
            $freshOrder->makeHidden(['guest_device_token', 'customer_phone']);
        }

        return response()->json([
            'order' => $freshOrder,
            'message' => $updated ? 'Status pembayaran berhasil diperbarui.' : 'Status pembayaran masih menunggu.',
        ]);
    }

    public function recover(Request $request): JsonResponse
    {
        $request->merge([
            'customer_name' => trim((string) $request->input('customer_name', '')),
        ]);

        $validated = $request->validate([
            'phone' => ['required', 'string', 'max:32'],
            'customer_name' => ['required', 'string', 'max:160'],
        ], [
            'phone.required' => 'Masukkan nomor HP yang digunakan saat memesan.',
            'customer_name.required' => 'Masukkan nama pada pesanan untuk verifikasi.',
        ]);

        $normalized = Order::normalizeIndonesianPhone($validated['phone']);
        if (!$normalized || !preg_match('/^08[0-9]{8,12}$/', $normalized)) {
            return response()->json([
                'message' => 'Format nomor HP tidak valid. Gunakan nomor yang diawali 08 (contoh: 08123456789).',
            ], 422);
        }

        $customerName = trim($validated['customer_name']);
        if ($customerName === '') {
            return response()->json([
                'message' => 'Masukkan nama pada pesanan untuk verifikasi.',
            ], 422);
        }

        Order::expirePendingOrders();

        [$rangeStart, $rangeEnd] = Order::wibBounds(
            now('Asia/Jakarta')->subDays(7)->startOfDay(),
            now('Asia/Jakarta')->endOfDay(),
        );

        $rawTrimmed = trim($validated['phone']);
        $orders = Order::query()
            ->whereBetween('created_at', [$rangeStart, $rangeEnd])
            ->whereRaw('LOWER(TRIM(customer_name)) = LOWER(?)', [$customerName])
            ->where(function ($query) use ($normalized, $rawTrimmed): void {
                $query->where('customer_phone', $normalized)
                    ->orWhere('customer_phone', $rawTrimmed);
            })
            ->latest()
            ->limit(5)
            ->get([
                'order_number',
                'daily_ticket_number',
                'customer_name',
                'order_status',
                'payment_status',
                'total',
                'created_at',
            ]);

        if ($orders->isEmpty()) {
            return response()->json([
                'message' => 'Tidak ditemukan pesanan dalam 7 hari terakhir yang cocok dengan nomor HP dan nama tersebut.',
            ], 404);
        }

        return response()->json([
            'orders' => $orders,
        ]);
    }
}
