<?php

namespace App\Modules\Product\Http\Controllers;

use App\Modules\Product\Models\Category;
use App\Modules\Product\Models\Product;
use Illuminate\Http\JsonResponse;

class CategoryController
{
    public function index(): JsonResponse
    {
        return response()->json([
            'status' => 'success',
            'message' => 'Danh sách danh mục.',
            'data' => Category::query()
                ->where('slug', 'not like', 'qa-%')
                ->where(function ($query): void {
                    if (filter_var(env('DEMO_HOUSEHOLD_CATALOG_ENABLED', false), FILTER_VALIDATE_BOOL)) {
                        $query->where('slug', 'like', 'do-cu-%');
                        return;
                    }

                    $query->whereNotIn('slug', ['dien-tu', 'sach-va-giao-trinh', 'do-dung-hoc-tap', 'thoi-trang', 'do-gia-dung', 'khac'])
                        ->orWhereHas('products', fn ($products) => $products->where('status', Product::STATUS_ACTIVE));
                })
                ->orderBy('name')
                ->get(['id', 'name', 'slug']),
        ]);
    }
}
