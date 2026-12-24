<?php

namespace App\Services\Orders;

use App\Models\Addon;
use App\Models\Bundle;
use App\Models\Customer;
use App\Models\Order;
use App\Models\Product;
use App\Models\Promotion;
use App\Services\Loyalty\LoyaltyService;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class CreateOrderService
{
    public function create(array $data, ?string $idempotencyKey = null, ?int $cashierStaffId = null): Order
    {
        if ($idempotencyKey !== null && ($existing = Order::with(['items', 'payments'])->where('idempotency_key', $idempotencyKey)->first())) {
            return $existing;
        }

        $allowedMethods = $cashierStaffId !== null
            ? ['cash', 'qris', 'edc']
            : ['cash', 'midtrans', 'qris', 'va'];

        if (!in_array($data['payment_method'], $allowedMethods, true)) {
            throw ValidationException::withMessages([
                'payment_method' => 'Metode pembayaran tidak didukung.',
            ]);
        }

        $confirmImmediately = $cashierStaffId !== null && (bool) ($data['confirm_immediately'] ?? true);
        if ($cashierStaffId !== null && $data['payment_method'] !== 'cash' && !$confirmImmediately) {
            throw ValidationException::withMessages([
                'confirm_immediately' => 'Pembayaran non-tunai di kasir harus langsung dikonfirmasi lunas.',
            ]);
        }

        if (!empty($data['customer_id']) || !empty($data['guest_device_token'])) {
            Order::expirePendingOrders();
        }

        try {
            $result = DB::transaction(function () use ($data, $idempotencyKey, $cashierStaffId, $confirmImmediately): array {
                if ($idempotencyKey !== null && ($existing = Order::with(['items', 'payments'])->where('idempotency_key', $idempotencyKey)->first())) {
                    return ['order' => $existing, 'needs_snap' => false, 'reused' => true];
                }

                if (!empty($data['customer_id'])) {
                    Customer::query()->whereKey($data['customer_id'])->lockForUpdate()->first();

                    $activePending = Order::query()
                        ->where('customer_id', $data['customer_id'])
                        ->where('order_status', 'MENUNGGU_PEMBAYARAN')
                        ->where('payment_status', 'MENUNGGU')
                        ->whereBetween('created_at', Order::wibDayRange())
                        ->where(function ($q) {
                            $q->whereNull('expires_at')->orWhere('expires_at', '>', Order::wibTimestamp(now('Asia/Jakarta')));
                        })
                        ->lockForUpdate()
                        ->first();

                    if ($activePending) {
                        $ticketLabel = $activePending->daily_ticket_number ?? $activePending->order_number;
                        throw ValidationException::withMessages([
                            'items' => "Anda masih memiliki pesanan {$ticketLabel} yang belum dibayar. Silakan selesaikan pembayaran atau tunggu hingga kedaluwarsa.",
                        ]);
                    }
                } elseif (!empty($data['guest_device_token'])) {
                    if (DB::connection()->getDriverName() === 'pgsql') {
                        DB::statement("SELECT pg_advisory_xact_lock(hashtext('guest_pending_' || ?))", [$data['guest_device_token']]);
                    }

                    $activePending = Order::query()
                        ->whereNull('customer_id')
                        ->where('guest_device_token', $data['guest_device_token'])
                        ->where('order_status', 'MENUNGGU_PEMBAYARAN')
                        ->where('payment_status', 'MENUNGGU')
                        ->whereBetween('created_at', Order::wibDayRange())
                        ->where(function ($q) {
                            $q->whereNull('expires_at')->orWhere('expires_at', '>', Order::wibTimestamp(now('Asia/Jakarta')));
                        })
                        ->lockForUpdate()
                        ->first();

                    if ($activePending) {
                        $ticketLabel = $activePending->daily_ticket_number ?? $activePending->order_number;
                        throw ValidationException::withMessages([
                            'items' => "Anda masih memiliki pesanan {$ticketLabel} yang belum dibayar. Silakan selesaikan pembayaran atau tunggu hingga kedaluwarsa.",
                        ]);
                    }
                }
            $itemsList = collect($data['items']);
            $productIds = $itemsList->pluck('product_id')->filter()->unique();
            $bundleIds = $itemsList->pluck('bundle_id')->filter()->unique();

            $products = $productIds->isNotEmpty()
                ? Product::query()->with('addons')->whereIn('id', $productIds)->lockForUpdate()->get()->keyBy('id')
                : collect();

            if ($products->count() !== $productIds->count()) {
                throw ValidationException::withMessages(['items' => 'Satu atau lebih menu tidak ditemukan.']);
            }

            $bundles = $bundleIds->isNotEmpty()
                ? Bundle::query()->with(['components.product'])->whereIn('id', $bundleIds)->lockForUpdate()->get()->keyBy('id')
                : collect();

            if ($bundles->count() !== $bundleIds->count()) {
                throw ValidationException::withMessages(['items' => 'Satu atau lebih paket menu tidak ditemukan.']);
            }

            $subtotalCents = 0;
            $preparedItems = [];

            foreach ($itemsList as $item) {
                if (!empty($item['product_id'])) {
                    /** @var Product|null $product */
                    $product = $products->get($item['product_id']);
                    if (!$product || !$product->is_active || !$product->is_available || $product->trashed()) {
                        throw ValidationException::withMessages([
                            'items' => "Menu {$product?->name} sedang tidak tersedia.",
                        ]);
                    }

                    $optionGroups = is_array($product->option_groups) ? $product->option_groups : [];
                    $selectedOptions = is_array($item['selected_options'] ?? null) ? $item['selected_options'] : [];
                    $requestedAddonIds = array_values(array_unique(array_map('intval', $item['addon_ids'] ?? [])));
                    $specialInstructions = $item['special_instructions'] ?? null;
                    $instructionLines = [];

                    if (!empty($optionGroups)) {
                        $expectedNames = [];

                        foreach ($optionGroups as $group) {
                            $groupName = trim((string) ($group['name'] ?? ''));
                            if ($groupName === '') {
                                continue;
                            }
                            $expectedNames[] = $groupName;
                            $allowedOptions = array_map(static fn ($opt): string => trim((string) $opt), $group['options'] ?? []);
                            $chosen = isset($selectedOptions[$groupName]) ? trim((string) $selectedOptions[$groupName]) : '';

                            if ($chosen === '' || !in_array($chosen, $allowedOptions, true)) {
                                throw ValidationException::withMessages([
                                    'items' => "Silakan pilih {$groupName} yang valid untuk menu {$product->name}.",
                                ]);
                            }

                            $instructionLines[] = $chosen;
                        }

                        foreach (array_keys($selectedOptions) as $providedGroup) {
                            if (!in_array((string) $providedGroup, $expectedNames, true)) {
                                throw ValidationException::withMessages([
                                    'items' => "Pilihan {$providedGroup} tidak tersedia untuk menu {$product->name}.",
                                ]);
                            }
                        }
                    } else {
                        if (!empty($selectedOptions)) {
                            throw ValidationException::withMessages([
                                'items' => "Pilihan varian tidak tersedia untuk menu {$product->name}.",
                            ]);
                        }
                        if (!empty($specialInstructions) && !$product->allow_notes) {
                            throw ValidationException::withMessages([
                                'items' => "Catatan khusus tidak tersedia untuk menu {$product->name}.",
                            ]);
                        }
                        if (!empty($specialInstructions)) {
                            $instructionLines[] = trim((string) $specialInstructions);
                        }
                    }

                    $addonsPriceCents = 0;
                    if (!empty($requestedAddonIds)) {
                        $attachedAddons = $product->addons->keyBy('id');
                        $lockedAddons = Addon::query()->whereIn('id', $requestedAddonIds)->lockForUpdate()->get()->keyBy('id');
                        foreach ($requestedAddonIds as $addonId) {
                            if (!$attachedAddons->has($addonId)) {
                                throw ValidationException::withMessages([
                                    'items' => "Tambahan menu yang dipilih tidak tersedia untuk {$product->name}.",
                                ]);
                            }
                            $addon = $lockedAddons->get($addonId);
                            if (!$addon || !$addon->is_active || !$addon->is_available || $addon->trashed()) {
                                throw ValidationException::withMessages([
                                    'items' => "Tambahan {$addon?->name} sedang habis atau tidak tersedia.",
                                ]);
                            }

                            $addonCents = $this->toCents((string) $addon->price);
                            $addonsPriceCents += $addonCents;
                            $priceFormatted = 'Rp '.number_format((float) $addon->price, 0, ',', '.');
                            $instructionLines[] = "+ {$addon->name} (+{$priceFormatted})";
                        }
                    }

                    $specialInstructions = $instructionLines !== [] ? implode("\n", $instructionLines) : null;

                    $unitPriceCents = $this->toCents((string) $product->price) + $addonsPriceCents;
                    $lineTotalCents = $unitPriceCents * (int) $item['quantity'];
                    $subtotalCents += $lineTotalCents;
                    $preparedItems[] = [
                        'product_id' => $product->id,
                        'bundle_id' => null,
                        'product_name_snapshot' => $product->name,
                        'item_type' => $product->item_type,
                        'quantity' => (int) $item['quantity'],
                        'unit_price' => $this->fromCents($unitPriceCents),
                        'line_total' => $this->fromCents($lineTotalCents),
                        'special_instructions' => $specialInstructions,
                    ];
                } elseif (!empty($item['bundle_id'])) {
                    /** @var Bundle|null $bundle */
                    $bundle = $bundles->get($item['bundle_id']);
                    $now = now();
                    if (!$bundle || !$bundle->is_active) {
                        throw ValidationException::withMessages([
                            'items' => "Paket menu {$bundle?->name} sedang tidak aktif.",
                        ]);
                    }
                    if (($bundle->starts_at && $now->lt($bundle->starts_at)) || ($bundle->ends_at && $now->gt($bundle->ends_at))) {
                        throw ValidationException::withMessages([
                            'items' => "Masa berlaku paket menu {$bundle->name} belum dimulai atau sudah berakhir.",
                        ]);
                    }

                    $componentProductIds = $bundle->components->pluck('product_id')->filter()->unique();
                    $lockedComponentProducts = $componentProductIds->isNotEmpty()
                        ? Product::query()->whereIn('id', $componentProductIds)->lockForUpdate()->get()->keyBy('id')
                        : collect();

                    foreach ($bundle->components as $component) {
                        $compProduct = $lockedComponentProducts->get($component->product_id);
                        if (!$compProduct || !$compProduct->is_active || !$compProduct->is_available || $compProduct->trashed()) {
                            throw ValidationException::withMessages([
                                'items' => "Paket menu {$bundle->name} sedang tidak tersedia karena salah satu item ({$component->product?->name}) sedang habis.",
                            ]);
                        }
                    }

                    $unitPriceCents = $this->toCents((string) $bundle->price);
                    $lineTotalCents = $unitPriceCents * (int) $item['quantity'];
                    $subtotalCents += $lineTotalCents;

                    $preparedItems[] = [
                        'product_id' => null,
                        'bundle_id' => $bundle->id,
                        'product_name_snapshot' => $bundle->name,
                        'item_type' => 'bundle',
                        'quantity' => (int) $item['quantity'],
                        'unit_price' => $this->fromCents($unitPriceCents),
                        'line_total' => $this->fromCents($lineTotalCents),
                        'special_instructions' => $item['special_instructions'] ?? null,
                    ];
                } else {
                    throw ValidationException::withMessages(['items' => 'Item pesanan harus memiliki produk atau paket.']);
                }
            }

            $subtotal = $this->fromCents($subtotalCents);
            $discountCents = 0;
            $pointsDiscountCents = 0;
            $pricingSnapshot = ['currency' => 'IDR', 'discounts' => []];

            $pointsRedeemed = isset($data['points_redeemed']) ? (int) $data['points_redeemed'] : 0;
            $hasPromo = !empty($data['promo_code']);

            if ($hasPromo && $pointsRedeemed > 0) {
                throw ValidationException::withMessages([
                    'points_redeemed' => 'Poin loyalitas dan voucher promo tidak dapat digabungkan dalam satu pesanan.',
                ]);
            }

            if ($hasPromo) {
                $code = Str::upper(trim($data['promo_code']));
                /** @var Promotion|null $promo */
                $promo = Promotion::query()->where('code', $code)->where('is_active', true)->first();
                if (!$promo) {
                    throw ValidationException::withMessages([
                        'promo_code' => 'Kode promo tidak ditemukan atau sudah tidak aktif.',
                    ]);
                }
                $now = now();
                if (($promo->starts_at && $now->lt($promo->starts_at)) || ($promo->ends_at && $now->gt($promo->ends_at))) {
                    throw ValidationException::withMessages([
                        'promo_code' => 'Masa berlaku promo belum dimulai atau sudah berakhir.',
                    ]);
                }

                $minSpendCents = $this->toCents((string) $promo->min_spend);
                if ($subtotalCents < $minSpendCents) {
                    throw ValidationException::withMessages([
                        'promo_code' => "Minimal belanja untuk promo {$promo->code} adalah Rp ".number_format((float) $promo->min_spend, 0, ',', '.').".",
                    ]);
                }

                if ($promo->discount_type === 'percent') {
                    $discountCents = (int) round($subtotalCents * ((float) $promo->discount_value / 100));
                    if ($promo->max_discount !== null && (float) $promo->max_discount > 0) {
                        $maxCents = $this->toCents((string) $promo->max_discount);
                        $discountCents = min($discountCents, $maxCents);
                    }
                } else {
                    $discountCents = $this->toCents((string) $promo->discount_value);
                }

                $discountCents = min($discountCents, $subtotalCents);
                $discountTotalFormatted = $this->fromCents($discountCents);
                $pricingSnapshot = [
                    'currency' => 'IDR',
                    'promo' => [
                        'id' => $promo->id,
                        'code' => $promo->code,
                        'name' => $promo->name,
                        'discount_type' => $promo->discount_type,
                        'discount_value' => (string) $promo->discount_value,
                        'discount_amount' => $discountTotalFormatted,
                    ],
                    'discounts' => [
                        [
                            'type' => 'promo',
                            'code' => $promo->code,
                            'name' => $promo->name,
                            'amount' => $discountTotalFormatted,
                        ],
                    ],
                ];
            } elseif ($pointsRedeemed > 0) {
                $customerId = $data['customer_id'] ?? null;
                if (!$customerId) {
                    throw ValidationException::withMessages([
                        'points_redeemed' => 'Penukaran poin loyalitas hanya dapat digunakan oleh member yang telah login.',
                    ]);
                }

                /** @var Customer|null $customer */
                $customer = Customer::query()->where('id', $customerId)->lockForUpdate()->first();
                if (!$customer) {
                    throw ValidationException::withMessages([
                        'points_redeemed' => 'Data akun member tidak ditemukan.',
                    ]);
                }

                if ($customer->points_balance < $pointsRedeemed) {
                    throw ValidationException::withMessages([
                        'points_redeemed' => "Poin Anda tidak mencukupi (saldo poin: {$customer->points_balance}, ditukarkan: {$pointsRedeemed}).",
                    ]);
                }

                /** @var LoyaltyService $loyaltyService */
                $loyaltyService = app(LoyaltyService::class);
                $redemption = $loyaltyService->calculateRedemptionDiscount($pointsRedeemed, (float) $subtotal);

                $pointsDiscountCents = $this->toCents((string) $redemption['discount_amount']);
                $pointsDiscountCents = min($pointsDiscountCents, $subtotalCents);
                $pointsDiscountFormatted = $this->fromCents($pointsDiscountCents);

                $customer->decrement('points_balance', $pointsRedeemed);

                $pricingSnapshot = [
                    'currency' => 'IDR',
                    'loyalty' => [
                        'points_redeemed' => $pointsRedeemed,
                        'point_value_rupiah' => $redemption['point_value_rupiah'],
                        'discount_amount' => $pointsDiscountFormatted,
                    ],
                    'discounts' => [
                        [
                            'type' => 'loyalty_points',
                            'points' => $pointsRedeemed,
                            'amount' => $pointsDiscountFormatted,
                        ],
                    ],
                ];
            }

            $discountTotal = $this->fromCents($discountCents);
            $pointsDiscount = $this->fromCents($pointsDiscountCents);
            $totalCents = max(0, $subtotalCents - $discountCents - $pointsDiscountCents);
            $total = $this->fromCents($totalCents);

            $now = now();
            $isOnline = $cashierStaffId === null && in_array($data['payment_method'], ['midtrans', 'qris', 'va'], true);
            $isZeroTotalOnline = $isOnline && $totalCents <= 0;
            $effectiveConfirm = $confirmImmediately || $isZeroTotalOnline;
            $initialOrderStatus = $confirmImmediately
                ? 'SEDANG_DIBUAT'
                : ($isZeroTotalOnline ? 'PESANAN_DITERIMA' : 'MENUNGGU_PEMBAYARAN');

            $order = Order::create([
                'order_number' => $this->newOrderNumber(),
                'daily_ticket_number' => $this->newDailyTicketNumber(),
                'user_id' => $cashierStaffId,
                'customer_id' => $data['customer_id'] ?? null,
                'guest_device_token' => $data['guest_device_token'] ?? null,
                'customer_name' => $data['customer_name'],
                'customer_phone' => $data['customer_phone'] ?? null,
                'order_status' => $initialOrderStatus,
                'payment_status' => $effectiveConfirm ? 'BERHASIL' : 'MENUNGGU',
                'payment_method' => $data['payment_method'],
                'subtotal' => $subtotal,
                'discount_total' => $discountTotal,
                'points_discount' => $pointsDiscount,
                'total' => $total,
                'points_redeemed' => $pointsRedeemed,
                'pricing_snapshot' => $pricingSnapshot,
                'idempotency_key' => $idempotencyKey,
                'confirmed_at' => $effectiveConfirm ? $now : null,
                'expires_at' => $effectiveConfirm ? null : ($isOnline ? $now->copy()->addMinutes(15) : $now->copy()->addMinutes(10)),
            ]);

            foreach ($preparedItems as $item) {
                $order->items()->create([
                    'product_id' => $item['product_id'],
                    'bundle_id' => $item['bundle_id'],
                    'product_name_snapshot' => $item['product_name_snapshot'],
                    'item_type' => $item['item_type'],
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'line_total' => $item['line_total'],
                    'special_instructions' => $item['special_instructions'],
                    'preparation_status' => $confirmImmediately ? 'DIPROSES' : 'MENUNGGU',
                ]);
            }

            $order->payments()->create([
                'method' => $data['payment_method'],
                'status' => $effectiveConfirm ? 'BERHASIL' : 'MENUNGGU',
                'amount' => $total,
                'provider' => $isOnline ? 'midtrans' : ($cashierStaffId !== null && $data['payment_method'] !== 'cash' ? 'cashier_pos' : null),
                'provider_reference' => null,
                'provider_metadata' => null,
                'verified_by' => $confirmImmediately ? $cashierStaffId : null,
                'verified_at' => $effectiveConfirm ? $now : null,
            ]);

            if ($effectiveConfirm) {
                $order->printJobs()->createMany([
                    ['document_type' => 'invoice', 'destination' => 'cashier', 'status' => 'MENUNGGU'],
                    ['document_type' => 'kot', 'destination' => 'kitchen_bar', 'status' => 'MENUNGGU'],
                ]);
            }

            $historyReason = match (true) {
                $isZeroTotalOnline => 'Pesanan online bernilai Rp 0 otomatis lunas tanpa gateway pembayaran.',
                $confirmImmediately => 'Pesanan walk-in diinput oleh kasir dan langsung dibayar.',
                $cashierStaffId !== null => 'Pesanan walk-in dicatat oleh kasir. Menunggu pembayaran tunai.',
                $isOnline => 'Pesanan dibuat. Menunggu pembayaran online.',
                default => 'Pesanan dibuat oleh pelanggan.',
            };

            $order->statusHistory()->create([
                'from_status' => null,
                'to_status' => $initialOrderStatus,
                'actor_id' => $cashierStaffId,
                'reason' => $historyReason,
            ]);

            return [
                'order' => $order->load(['items', 'payments']),
                'needs_snap' => $isOnline && !$isZeroTotalOnline,
                'reused' => false,
            ];
            }, 3);
        } catch (UniqueConstraintViolationException $e) {
            if ($idempotencyKey !== null && ($existing = Order::with(['items', 'payments'])->where('idempotency_key', $idempotencyKey)->first())) {
                return $existing;
            }
            throw $e;
        }

        /** @var Order $order */
        $order = $result['order'];
        if (!empty($result['needs_snap'])) {
            try {
                $snapService = app(\App\Services\Payments\MidtransSnapService::class);
                $snapData = $snapService->createSnapTransaction($order);

                $payment = $order->payments()->where('provider', 'midtrans')->latest()->first();
                if ($payment) {
                    $payment->update([
                        'provider_reference' => $snapData['token'] ?? null,
                        'provider_metadata' => $snapData,
                    ]);
                }
            } catch (\Throwable $e) {
                DB::transaction(function () use ($order): void {
                    $locked = Order::query()->whereKey($order->id)->lockForUpdate()->first();
                    if ($locked) {
                        if ($locked->points_redeemed > 0 && $locked->customer_id) {
                            $cust = Customer::query()->whereKey($locked->customer_id)->lockForUpdate()->first();
                            $cust?->increment('points_balance', $locked->points_redeemed);
                        }
                        $locked->delete();
                    }
                }, 3);

                throw $e;
            }
        }

        return $order->fresh()->load(['items', 'payments']);
    }

    private function newOrderNumber(): string
    {
        do {
            $number = 'ST-'.now('Asia/Jakarta')->format('ymd').'-'.Str::upper(Str::random(6));
        } while (Order::where('order_number', $number)->exists());

        return $number;
    }

    private function newDailyTicketNumber(): string
    {
        $jakartaToday = now('Asia/Jakarta')->toDateString();
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement("SELECT pg_advisory_xact_lock(hashtext('daily_ticket_' || ?))", [$jakartaToday]);
        }

        $maxNumber = Order::query()
            ->whereBetween('created_at', Order::wibDayRange())
            ->whereNotNull('daily_ticket_number')
            ->pluck('daily_ticket_number')
            ->reduce(function (int $max, ?string $ticket): int {
                $num = (int) preg_replace('/\D+/', '', (string) $ticket);

                return max($max, $num);
            }, 0);

        return sprintf('#%03d', $maxNumber + 1);
    }

    private function toCents(string $amount): int
    {
        [$whole, $fraction] = array_pad(explode('.', $amount, 2), 2, '0');

        return ((int) $whole * 100) + (int) str_pad(substr($fraction, 0, 2), 2, '0');
    }

    private function fromCents(int $amount): string
    {
        return intdiv($amount, 100).'.'.str_pad((string) ($amount % 100), 2, '0', STR_PAD_LEFT);
    }
}
