<?php

namespace App\Modules\Product\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Product extends Model
{
    public const STATUS_PENDING_REVIEW = 'pending_review';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_RESERVED = 'reserved';

    public const STATUS_SOLD = 'sold';

    public const STATUS_HIDDEN = 'hidden';

    public const STATUS_DRAFT = 'draft';
    public const STATUS_PENDING_LISTING_PAYMENT = 'pending_listing_payment';

    public const STATUSES = ['draft', 'pending_review', 'pending_listing_payment', 'active', 'reserved', 'sold', 'hidden'];

    public const CONDITIONS = ['new', 'like_new', 'good', 'fair'];

    public const OPERATING_STATUSES = ['working', 'partial', 'not_working', 'untested', 'not_applicable'];

    public const HANDOVER_METHODS = ['delivery', 'pickup', 'both'];

    protected $fillable = [
        'seller_id', 'category_id', 'title', 'description', 'price', 'condition',
        'negotiable', 'min_price', 'status', 'hide_reason', 'province', 'district', 'operating_status', 'handover_method',
    ];

    protected function casts(): array
    {
        return ['price' => 'integer', 'negotiable' => 'boolean', 'min_price' => 'integer'];
    }

    public function allowedHandoverMethods(): array
    {
        return match ($this->handover_method) {
            'pickup' => ['pickup'],
            'both' => ['delivery', 'pickup'],
            default => ['delivery'],
        };
    }

    public function resolveHandoverMethod(?string $requested): string
    {
        $allowed = $this->allowedHandoverMethods();
        $method = $requested ?? $allowed[0];
        abort_unless(in_array($method, $allowed, true), 409, 'Hình thức giao nhận này không còn khả dụng.');

        return $method;
    }

    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class)->orderBy('sort_order');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function seller(): BelongsTo
    {
        return $this->belongsTo(\App\Modules\User\Models\User::class, 'seller_id');
    }

    public function reviews(): HasMany
    {
        return $this->hasMany(\App\Modules\Order\Models\Order::class)->whereNotNull('review_rating');
    }

    public function favorites(): HasMany
    {
        return $this->hasMany(Favorite::class);
    }

    public function publication(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(ProductPublication::class);
    }

    public function currentPromotion(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(ProductPromotion::class)->where('status', 'active')
            ->where('starts_at', '<=', now())->where('expires_at', '>', now())
            ->orderByRaw("CASE WHEN package_type = 'vip' THEN 2 ELSE 1 END DESC")->orderByDesc('expires_at');
    }

    public function nextPromotion(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(ProductPromotion::class)->where('status', 'active')->orderByDesc('expires_at');
    }
}
