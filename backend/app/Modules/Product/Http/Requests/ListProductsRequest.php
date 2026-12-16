<?php

namespace App\Modules\Product\Http\Requests;

use App\Modules\Product\Models\Product;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ListProductsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'q' => ['sometimes', 'string', 'max:200'],
            'sort' => ['sometimes', Rule::in(['newest', 'oldest', 'price_asc', 'price_desc'])],
            'page' => ['sometimes', 'array'],
            'page.number' => ['sometimes', 'integer', 'min:0'],
            'page.size' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'filter' => ['sometimes', 'array'],
            'filter.province' => ['sometimes', 'string', 'max:100'],
            'filter.condition' => ['sometimes', Rule::in(Product::CONDITIONS)],
            'filter.category_id' => ['sometimes', 'integer', 'exists:categories,id'],
            'filter.seller_id' => ['sometimes', 'integer', 'exists:users,id'],
            'filter.min_price' => ['sometimes', 'integer', 'min:1'],
            'filter.max_price' => ['sometimes', 'integer', 'min:1', Rule::when($this->input('filter.min_price') !== null, ['gte:filter.min_price'])],
            'filter.status' => ['sometimes', Rule::in(Product::STATUSES)],
            'filter.age_days' => ['sometimes', Rule::in([30, 60, 90])],
        ];
    }
}
