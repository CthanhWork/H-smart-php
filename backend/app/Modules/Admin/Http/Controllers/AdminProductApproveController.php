<?php

namespace App\Modules\Admin\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Product\Actions\ApproveProductAction;
use App\Modules\Product\Models\Product;
use App\Modules\Admin\Services\AdminAuditLogger;
use App\Modules\Notification\Services\NotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AdminProductApproveController extends Controller
{
    public function __construct(
        private readonly ApproveProductAction $approveProductAction
    ) {}

    public function __invoke(Request $request, int $productId, AdminAuditLogger $audit, NotificationService $notifications): JsonResponse
    {
        $product = Product::find($productId);

        if (!$product) {
            return response()->json([
                'success' => false,
                'status' => 404,
                'message' => 'Product not found',
                'data' => null,
            ], 404);
        }

        try {
            $product = $this->approveProductAction->execute($product);
            $audit->record($request->user(), 'product_approved', 'product', $product->id, 'Duyệt sản phẩm: '.$product->title, ['status' => $product->status, 'publication_fee' => $product->publication?->fee_amount]);
            $notifications->send($product->seller, $request->user(), 'product_approved', 'Tin đăng đã được duyệt', $product->status === Product::STATUS_PENDING_LISTING_PAYMENT
                ? 'Tin “'.$product->title.'” đã được duyệt. Hãy thanh toán phí đăng trước khi tin được hiển thị.'
                : 'Tin “'.$product->title.'” đã được duyệt và đang hiển thị.', '/me/products', ['product_id' => $product->id, 'status' => $product->status]);

            return response()->json([
                'success' => true,
                'status' => 200,
                'message' => 'Product approved successfully',
                'data' => ['product' => $product],
            ]);
        } catch (\DomainException $e) {
            return response()->json([
                'success' => false,
                'status' => 409,
                'message' => $e->getMessage(),
                'data' => null,
            ], 409);
        }
    }
}
