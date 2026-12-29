<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\DB;

class Order extends Model
{
    protected $fillable = [
        'order_number', 'daily_ticket_number', 'user_id', 'customer_id', 'guest_device_token',
        'customer_name', 'customer_phone', 'order_status',
        'payment_status', 'payment_method', 'subtotal', 'discount_total',
        'points_discount', 'total', 'points_redeemed', 'pricing_snapshot',
        'idempotency_key', 'confirmed_at', 'completed_at', 'cancelled_at', 'expires_at',
    ];

    protected $appends = ['snap_token', 'snap_redirect_url', 'cancellation_type', 'cancellation_reason'];

    protected function casts(): array
    {
        return [
            'subtotal' => 'decimal:2',
            'discount_total' => 'decimal:2',
            'points_discount' => 'decimal:2',
            'total' => 'decimal:2',
            'points_redeemed' => 'integer',
            'pricing_snapshot' => 'array',
            'confirmed_at' => 'datetime',
            'completed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function printJobs(): HasMany
    {
        return $this->hasMany(PrintJob::class);
    }

    public function statusHistory(): HasMany
    {
        return $this->hasMany(OrderStatusHistory::class);
    }

    public function latestCancellation(): HasOne
    {
        return $this->hasOne(OrderStatusHistory::class)->where('to_status', 'DIBATALKAN')->latestOfMany();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function getSnapTokenAttribute(): ?string
    {
        if ($this->relationLoaded('payments')) {
            $payment = $this->payments
                ->where('provider', 'midtrans')
                ->where('status', 'MENUNGGU')
                ->first();

            return $payment?->provider_reference;
        }

        return null;
    }

    public function getSnapRedirectUrlAttribute(): ?string
    {
        if ($this->relationLoaded('payments')) {
            $payment = $this->payments
                ->where('provider', 'midtrans')
                ->where('status', 'MENUNGGU')
                ->first();

            return $payment?->provider_metadata['redirect_url']
                ?? $payment?->provider_metadata['snap_redirect_url']
                ?? null;
        }

        return null;
    }

    public function getCancellationReasonAttribute(): ?string
    {
        if ($this->order_status !== 'DIBATALKAN') {
            return null;
        }

        if ($this->relationLoaded('latestCancellation')) {
            return $this->latestCancellation?->reason;
        }

        return null;
    }

    public function getCancellationTypeAttribute(): ?string
    {
        if ($this->order_status !== 'DIBATALKAN') {
            return null;
        }

        $reason = mb_strtolower((string) ($this->cancellation_reason ?? ''));
        if ($reason !== '') {
            if (str_contains($reason, 'pelanggan')) {
                return 'customer';
            }
            if (str_contains($reason, 'batas waktu') || str_contains($reason, 'kedaluwarsa') || str_contains($reason, 'expire')) {
                return 'expired';
            }
        }

        if ($this->relationLoaded('payments')) {
            $hasExpiredPayment = $this->payments->contains(fn ($p): bool => $p->status === 'KADALUARSA');
            if ($hasExpiredPayment) {
                return 'expired';
            }
        }

        return 'system';
    }

    public function refundRedeemedPointsIfCancelled(?string $previousStatus = null, ?string $customReason = null): bool
    {
        if ($this->points_redeemed > 0 && $this->customer_id) {
            $snapshot = $this->pricing_snapshot ?? [];
            if (!empty($snapshot['loyalty']['points_refunded'])) {
                return false;
            }

            $customer = Customer::query()->where('id', $this->customer_id)->lockForUpdate()->first();
            if ($customer) {
                $customer->increment('points_balance', $this->points_redeemed);

                $snapshot['loyalty']['points_refunded'] = true;
                $snapshot['loyalty']['points_refunded_at'] = now()->toISOString();
                $this->update(['pricing_snapshot' => $snapshot]);

                $reason = $customReason
                    ? "{$customReason} ({$this->points_redeemed} poin loyalitas dikembalikan otomatis)."
                    : "Pengembalian {$this->points_redeemed} poin loyalitas karena pesanan dibatalkan/kedaluwarsa.";

                $this->statusHistory()->create([
                    'from_status' => $previousStatus ?? 'MENUNGGU_PEMBAYARAN',
                    'to_status' => 'DIBATALKAN',
                    'reason' => $reason,
                ]);

                return true;
            }
        }

        return false;
    }

    /**
     * Evaluates start/end boundaries of a Jakarta (WIB) calendar day converted to app timezone
     * so PostgreSQL queries work deterministically even under PgBouncer transaction pooling.
     */
    public static function wibBounds(\Illuminate\Support\Carbon $start, \Illuminate\Support\Carbon $end): array
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            return [
                $start->copy()->setTimezone('Asia/Jakarta')->format('Y-m-d H:i:sP'),
                $end->copy()->setTimezone('Asia/Jakarta')->format('Y-m-d H:i:sP'),
            ];
        }

        $appTz = (string) config('app.timezone', 'Asia/Jakarta');

        return [
            $start->copy()->setTimezone($appTz),
            $end->copy()->setTimezone($appTz),
        ];
    }

    public static function wibDayRange(mixed $date = null): array
    {
        $day = $date instanceof \DateTimeInterface
            ? \Illuminate\Support\Carbon::instance($date)->setTimezone('Asia/Jakarta')
            : ($date
                ? \Illuminate\Support\Carbon::parse((string) $date, 'Asia/Jakarta')
                : now('Asia/Jakarta'));

        return static::wibBounds($day->copy()->startOfDay(), $day->copy()->endOfDay());
    }

    public static function wibTimestamp(\DateTimeInterface $dateTime): mixed
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            return \Illuminate\Support\Carbon::instance($dateTime)
                ->setTimezone('Asia/Jakarta')
                ->format('Y-m-d H:i:sP');
        }

        $appTz = (string) config('app.timezone', 'Asia/Jakarta');

        return \Illuminate\Support\Carbon::instance($dateTime)->setTimezone($appTz);
    }

    public static function normalizeIndonesianPhone(?string $raw): ?string
    {
        if ($raw === null) {
            return null;
        }
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return null;
        }
        $hasLeadingPlus = str_starts_with($trimmed, '+');
        $digits = preg_replace('/[^0-9]/', '', $trimmed) ?? '';
        if ($digits === '') {
            return null;
        }
        if (str_starts_with($digits, '62')) {
            $rest = ltrim(substr($digits, 2), '0');

            return '0' . $rest;
        }

        return ($hasLeadingPlus ? '+' : '') . $digits;
    }

    public static function expirePendingOrders(): int
    {
        $expiredIds = static::query()
            ->where('order_status', 'MENUNGGU_PEMBAYARAN')
            ->where('payment_status', 'MENUNGGU')
            ->whereNotNull('expires_at')
            ->where('expires_at', '<', static::wibTimestamp(now('Asia/Jakarta')))
            ->pluck('id');

        $count = 0;
        foreach ($expiredIds as $orderId) {
            $cancelled = DB::transaction(function () use ($orderId): bool {
                $order = static::query()->whereKey($orderId)->lockForUpdate()->first();
                if (
                    !$order
                    || $order->order_status !== 'MENUNGGU_PEMBAYARAN'
                    || $order->payment_status !== 'MENUNGGU'
                ) {
                    return false;
                }

                $previousStatus = $order->order_status;
                $order->update([
                    'order_status' => 'DIBATALKAN',
                    'payment_status' => 'GAGAL',
                    'cancelled_at' => now(),
                ]);

                $order->payments()->where('status', 'MENUNGGU')->update([
                    'status' => 'KADALUARSA',
                ]);

                $refunded = $order->refundRedeemedPointsIfCancelled(
                    $previousStatus,
                    'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran.'
                );
                if (!$refunded) {
                    $order->statusHistory()->create([
                        'from_status' => $previousStatus,
                        'to_status' => 'DIBATALKAN',
                        'reason' => 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran.',
                    ]);
                }

                return true;
            }, 3);

            if ($cancelled) {
                $count++;
            }
        }

        return $count;
    }
}
