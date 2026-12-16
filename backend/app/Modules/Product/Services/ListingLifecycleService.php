<?php

namespace App\Modules\Product\Services;

use App\Modules\Notification\Models\InAppNotification;
use App\Modules\Notification\Services\NotificationService;
use App\Modules\Product\Models\Product;
use App\Modules\Product\Models\ProductPublication;
use App\Modules\User\Models\User;
use Illuminate\Support\Facades\DB;

class ListingLifecycleService
{
    public function run(NotificationService $notifications): int
    {
        $sent = 0;
        $quota = app(ListingPublicationService::class);
        foreach (User::query()->select('id')->cursor() as $user) {
            $quote = $quota->quote((int) $user->id);
            $key = 'quota:'.$quote['month_key'].':'.$user->id.':'.$quote['remaining'];
            if ($quote['remaining'] <= 1 && !InAppNotification::where('recipient_id', $user->id)->where('type', 'listing_quota_low')->whereJsonContains('data->key', $key)->exists()) {
                $title = $quote['remaining'] ? 'Sắp hết lượt đăng miễn phí' : 'Đã hết lượt đăng miễn phí';
                $body = $quote['remaining'] ? 'Bạn còn 1 lượt đăng miễn phí trong tháng này.' : 'Bạn đã hết lượt đăng miễn phí tháng này. Phí tin tiếp theo là '.number_format($quote['fee'], 0, ',', '.').'đ; phí sẽ được xác nhận trước khi xuất bản.';
                $notifications->send($user, null, 'listing_quota_low', $title, $body, '/me/products', ['key' => $key]); $sent++;
            }
        }
        $publications = ProductPublication::with(['seller', 'product'])->where('status', 'published')->whereNotNull('published_at')->where('published_at', '<=', now()->subDays(30))->get();
        foreach ($publications as $publication) {
            $product = $publication->product;
            if (!$product || !$publication->seller || $product->status !== Product::STATUS_ACTIVE) continue;
            $lifecycleStart = $publication->reconfirmed_at && $publication->reconfirmed_at->greaterThan($publication->published_at)
                ? $publication->reconfirmed_at : $publication->published_at;
            $days = $lifecycleStart->diffInDays(now());
            if ($days >= 67) {
                DB::transaction(function () use ($product, $publication, $notifications, &$sent) {
                    $locked = Product::lockForUpdate()->find($product->id);
                    if (!$locked || $locked->status !== Product::STATUS_ACTIVE) return;
                    $locked->update(['status' => Product::STATUS_HIDDEN, 'hide_reason' => 'Tạm ẩn tự động: chưa xác nhận còn bán sau 7 ngày nhắc.']);
                    $key = 'listing:'.$publication->id.':auto_hidden';
                    if (!InAppNotification::where('recipient_id', $publication->seller_id)->where('type', 'listing_auto_hidden')->whereJsonContains('data->key', $key)->exists()) {
                        $notifications->send($publication->seller, null, 'listing_auto_hidden', 'Tin đã tạm ẩn', 'Tin “'.$locked->title.'” đã tạm ẩn vì chưa xác nhận còn bán. Bạn có thể gửi duyệt lại để mở tin.', '/me/products', ['key' => $key, 'product_id' => $locked->id]); $sent++;
                    }
                }); continue;
            }
            $milestone = $days >= 60 ? 60 : ($days >= 30 ? 30 : 0);
            if (!$milestone) continue;
            $key = 'listing:'.$publication->id.':'.$milestone;
            $type = $milestone === 60 ? 'listing_reconfirm' : 'listing_30_days';
            if (InAppNotification::where('recipient_id', $publication->seller_id)->where('type', $type)->whereJsonContains('data->key', $key)->exists()) continue;
            $body = $milestone === 60 ? 'Tin “'.$product->title.'” đã hiển thị 60 ngày. Hãy xác nhận còn bán trong 7 ngày tới để tin không bị tạm ẩn.' : 'Tin “'.$product->title.'” đã hiển thị 30 ngày. Hãy kiểm tra giá, hình ảnh, mô tả và tình trạng sản phẩm.';
            $notifications->send($publication->seller, null, $type, $milestone === 60 ? 'Xác nhận tin vẫn còn bán' : 'Kiểm tra tin đăng đã lâu', $body, '/me/products', ['key' => $key, 'product_id' => $product->id]); $sent++;
        }
        return $sent;
    }

    public function reconfirm(int $sellerId, int $productId): Product
    {
        $product = Product::with('publication')->where('seller_id', $sellerId)->where('status', Product::STATUS_ACTIVE)->findOrFail($productId);
        $product->publication?->update(['reconfirmed_at' => now()]);
        $key = 'listing:'.$product->publication?->id.':60';
        InAppNotification::where('recipient_id', $sellerId)->where('type', 'listing_reconfirm')->whereJsonContains('data->key', $key)->delete();
        return $product;
    }
}
