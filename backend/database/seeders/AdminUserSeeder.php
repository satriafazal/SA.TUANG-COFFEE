<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;

class AdminUserSeeder extends Seeder
{
    public function run(): void
    {
        $configuredPassword = config('services.admin_seed.password');
        if (app()->environment('production') && empty($configuredPassword)) {
            Log::warning('AdminUserSeeder dilewati di production karena ADMIN_SEED_PASSWORD belum disetel.');
            return;
        }

        $name = config('services.admin_seed.name') ?: 'Admin SA.TUANG';
        $email = mb_strtolower(trim((string) (config('services.admin_seed.email') ?: 'admin@satuang.test')));
        $password = $configuredPassword ?: 'admin123';

        $existing = User::query()->whereRaw('LOWER(email) = ?', [$email])->first();
        if ($existing) {
            if (app()->environment('production')) {
                return;
            }
            $existing->update([
                'name' => $name,
                'password' => Hash::make($password),
                'role' => 'admin',
                'is_active' => true,
            ]);
            return;
        }

        User::query()->create([
            'name' => $name,
            'email' => $email,
            'password' => Hash::make($password),
            'role' => 'admin',
            'is_active' => true,
        ]);
    }
}
