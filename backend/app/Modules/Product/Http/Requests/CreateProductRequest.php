<?php

namespace App\Modules\Product\Http\Requests;

use App\Modules\Product\Models\Product;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class CreateProductRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'min:3', 'max:200'],
            'description' => ['required', 'string', 'min:10', 'max:5000'],
            'price' => ['required', 'integer', 'min:1', 'max:999999999999'],
            'category_id' => ['required', 'integer', 'exists:categories,id'],
            'province' => ['nullable', 'string', 'max:100', 'required_with:district'],
            'district' => ['sometimes', 'nullable', 'string', 'max:100'],
            'operating_status' => ['sometimes', 'nullable', Rule::in(Product::OPERATING_STATUSES)],
            'handover_method' => ['sometimes', 'nullable', Rule::in(Product::HANDOVER_METHODS)],
            'condition' => ['required', 'string', Rule::in(Product::CONDITIONS)],
            'negotiable' => ['sometimes', 'boolean'],
            'min_price' => ['nullable', 'required_if:negotiable,1', 'integer', 'min:1', 'lte:price'],
            'images' => ['required', 'array', 'min:1', 'max:5'],
            'images.*' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'extensions:jpg,jpeg,png,webp', 'max:10240'],
            'seller_id' => ['prohibited'],
            'status' => ['prohibited'],
        ];
    }
}
