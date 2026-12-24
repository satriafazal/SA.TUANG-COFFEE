<?php

namespace Database\Seeders;

use App\Models\Addon;
use App\Models\Bundle;
use App\Models\BundleComponent;
use App\Models\Category;
use App\Models\Product;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class DemoCatalogSeeder extends Seeder
{
    /** Seed real scraped SA.TUANG COFFEE menu catalog (GoFood & GrabFood). */
    public function run(): void
    {
        if (app()->environment('production') && Product::query()->exists()) {
            return;
        }

        $manifestPath = database_path('seeders/data/scraped_menu.json');
        $sourceImagesDir = database_path('seeders/data/images');
        $targetImagesDir = storage_path('app/public/products');

        File::ensureDirectoryExists($targetImagesDir);
        if (File::isDirectory($sourceImagesDir)) {
            foreach (File::files($sourceImagesDir) as $file) {
                File::copy($file->getPathname(), $targetImagesDir . DIRECTORY_SEPARATOR . $file->getFilename());
            }
        }

        // 1. Kategori Induk
        $parentMinuman = Category::updateOrCreate(
            ['slug' => 'minuman'],
            [
                'name' => 'Minuman',
                'parent_id' => null,
                'item_type' => 'drink',
                'sort_order' => 1,
                'is_active' => true,
            ]
        );

        $parentMakanan = Category::updateOrCreate(
            ['slug' => 'makanan'],
            [
                'name' => 'Makanan',
                'parent_id' => null,
                'item_type' => 'food',
                'sort_order' => 2,
                'is_active' => true,
            ]
        );

        // 2. Sub-Kategori Real Menu SA.TUANG
        $subCategoriesData = [
            ['name' => 'Signature Coffee', 'parent_id' => $parentMinuman->id, 'item_type' => 'drink', 'sort_order' => 1],
            ['name' => 'Coffee Based', 'parent_id' => $parentMinuman->id, 'item_type' => 'drink', 'sort_order' => 2],
            ['name' => 'Non Coffee', 'parent_id' => $parentMinuman->id, 'item_type' => 'drink', 'sort_order' => 3],
            ['name' => 'Tea Based', 'parent_id' => $parentMinuman->id, 'item_type' => 'drink', 'sort_order' => 4],
            ['name' => 'Rice Bowl', 'parent_id' => $parentMakanan->id, 'item_type' => 'food', 'sort_order' => 1],
            ['name' => 'Pasta Series', 'parent_id' => $parentMakanan->id, 'item_type' => 'food', 'sort_order' => 2],
            ['name' => 'Bread / Pastry', 'parent_id' => $parentMakanan->id, 'item_type' => 'food', 'sort_order' => 3],
            ['name' => 'Snacks', 'parent_id' => $parentMakanan->id, 'item_type' => 'food', 'sort_order' => 4],
        ];

        $categoryMap = [];
        foreach ($subCategoriesData as $cat) {
            $categoryMap[$cat['name']] = Category::updateOrCreate(
                ['slug' => Str::slug($cat['name'])],
                [
                    'name' => $cat['name'],
                    'parent_id' => $cat['parent_id'],
                    'item_type' => $cat['item_type'],
                    'sort_order' => $cat['sort_order'],
                    'is_active' => true,
                ]
            );
        }

        // 3. Opsi Varian / Level Menu
        $drinkOptions = [
            ['name' => 'Tingkat Gula', 'options' => ['Gula Normal', 'Sedikit Gula', 'Tanpa Gula']],
            ['name' => 'Tingkat Es', 'options' => ['Es Normal', 'Sedikit Es', 'Tanpa Es']],
        ];
        $spicyOptions = [
            ['name' => 'Tingkat Pedas', 'options' => ['Tidak Pedas', 'Sedang', 'Pedas']],
        ];

        // 4. Add-ons / Extra Topping
        $extraShot = Addon::updateOrCreate(['name' => 'Extra Shot Espresso'], ['price' => 6000, 'is_available' => true, 'is_active' => true]);
        $oatMilk = Addon::updateOrCreate(['name' => 'Oat Milk Upgrade'], ['price' => 8000, 'is_available' => true, 'is_active' => true]);
        $cheeseCream = Addon::updateOrCreate(['name' => 'Cheese Cream Foam'], ['price' => 6000, 'is_available' => true, 'is_active' => true]);
        $telurCeplok = Addon::updateOrCreate(['name' => 'Telur Mata Sapi'], ['price' => 6000, 'is_available' => true, 'is_active' => true]);
        $ekstraKeju = Addon::updateOrCreate(['name' => 'Ekstra Keju Parut'], ['price' => 6000, 'is_available' => true, 'is_active' => true]);

        // 5. Load Scraped Menu JSON
        $manifest = json_decode(File::get($manifestPath), true, 512, JSON_THROW_ON_ERROR);
        $productBySlug = [];
        $bundleItems = [];

        foreach ($manifest['items'] as $entry) {
            if ($entry['item_type'] === 'BUNDLE') {
                $bundleItems[] = $entry;
                continue;
            }

            $category = $categoryMap[$entry['sub_category']] ?? null;
            if (! $category) {
                continue;
            }

            $itemType = $entry['item_type'] === 'MINUMAN' ? 'drink' : 'food';
            $optionGroups = match ($entry['option_preset'] ?? null) {
                'drink' => $drinkOptions,
                'spicy' => $spicyOptions,
                default => null,
            };

            $product = Product::updateOrCreate(
                ['slug' => $entry['slug']],
                [
                    'category_id' => $category->id,
                    'name' => $entry['name'],
                    'description' => ($entry['description'] ?? '') !== '' ? $entry['description'] : null,
                    'item_type' => $itemType,
                    'price' => $entry['price'],
                    'image_path' => $entry['storage_image'],
                    'allow_notes' => false,
                    'option_groups' => $optionGroups,
                    'is_available' => true,
                    'is_active' => true,
                ]
            );

            // Pasangkan Add-ons relevan per kategori menu
            if ($itemType === 'drink' && ! str_contains($entry['slug'], '1-liter')) {
                if (in_array($entry['sub_category'], ['Signature Coffee', 'Coffee Based'], true)) {
                    $product->addons()->sync([$extraShot->id, $oatMilk->id, $cheeseCream->id]);
                } elseif ($entry['sub_category'] === 'Non Coffee') {
                    $product->addons()->sync([$oatMilk->id, $cheeseCream->id]);
                }
            } elseif ($entry['sub_category'] === 'Rice Bowl') {
                $product->addons()->sync([$telurCeplok->id]);
            } elseif ($entry['sub_category'] === 'Pasta Series') {
                $product->addons()->sync([$ekstraKeju->id]);
            }

            $productBySlug[$entry['slug']] = $product;
        }

        // 6. Paket Menu (All Day Offer!)
        foreach ($bundleItems as $entry) {
            $bundle = Bundle::updateOrCreate(
                ['slug' => $entry['slug']],
                [
                    'category_id' => null,
                    'name' => $entry['name'],
                    'description' => ($entry['description'] ?? '') !== '' ? $entry['description'] : null,
                    'price' => $entry['price'],
                    'image_path' => $entry['storage_image'],
                    'is_active' => true,
                ]
            );

            $bundle->components()->delete();
            foreach ($entry['components'] ?? [] as $comp) {
                $componentProduct = $productBySlug[$comp['product_slug']] ?? null;
                if (! $componentProduct) {
                    continue;
                }
                BundleComponent::create([
                    'bundle_id' => $bundle->id,
                    'product_id' => $componentProduct->id,
                    'quantity' => $comp['quantity'],
                ]);
            }
        }
    }
}
