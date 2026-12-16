<?php

use App\Modules\Auth\Http\Middleware\AuthenticateJwt;
use App\Modules\Order\Http\Controllers\OrderController;
use App\Modules\Order\Http\Controllers\OrderDisputeController;
use App\Modules\Order\Http\Controllers\VnPayController;
use App\Modules\Order\Http\Controllers\MockVnPayController;
use Illuminate\Support\Facades\Route;

Route::middleware('api')->get('/api/v1/payments/vnpay/ipn', [VnPayController::class, 'ipn'])->name('payments.vnpay.ipn');
Route::middleware('api')->get('/api/v1/payments/vnpay/return', [VnPayController::class, 'return'])->name('payments.vnpay.return');
Route::middleware('api')->get('/api/v1/payments/vnpay/wallet/ipn', [\App\Modules\Wallet\Http\Controllers\WalletVnPayController::class, 'ipn'])->name('payments.vnpay.wallet.ipn');
Route::middleware('api')->get('/api/v1/payments/vnpay/wallet/return', [\App\Modules\Wallet\Http\Controllers\WalletVnPayController::class, 'return'])->name('payments.vnpay.wallet.return');

if (app()->environment('testing')) {
    Route::middleware(['web', 'signed:relative'])->group(function (): void {
        Route::get('/payments/vnpay/mock/{txnRef}', [MockVnPayController::class, 'show'])->name('payments.vnpay.mock');
        Route::post('/payments/vnpay/mock/{txnRef}', [MockVnPayController::class, 'complete']);
    });
}

Route::middleware(['api', AuthenticateJwt::class])->prefix('api/v1/orders')->group(function (): void {
    Route::get('/quote', [OrderController::class, 'quote']);
    Route::get('/', [OrderController::class, 'index']);
    Route::post('/', [OrderController::class, 'store']);
    Route::get('/{id}', [OrderController::class, 'show'])->whereNumber('id');
    Route::post('/{id}/payment', [VnPayController::class, 'create'])->whereNumber('id');
    Route::post('/{id}/cod-deposit-refund-consent', [OrderDisputeController::class, 'acceptCodDepositWalletRefund'])->whereNumber('id');
    Route::post('/{id}/cancel', [OrderController::class, 'cancel'])->whereNumber('id');
    Route::post('/{id}/confirm', [OrderController::class, 'confirm'])->whereNumber('id');
    Route::post('/{id}/ready-for-pickup', [OrderController::class, 'readyForPickup'])->whereNumber('id');
    Route::post('/{id}/ship', [OrderController::class, 'ship'])->whereNumber('id');
    Route::post('/{id}/complete', [OrderController::class, 'complete'])->whereNumber('id');
    Route::post('/{id}/return-received', [OrderController::class, 'returnReceived'])->whereNumber('id');
    Route::post('/{id}/disputes', [OrderDisputeController::class, 'store'])->whereNumber('id');
    Route::get('/{orderId}/disputes/{disputeId}/evidence/{index}', [OrderDisputeController::class, 'evidence'])
        ->whereNumber('orderId')->whereNumber('disputeId')->whereNumber('index');
    // Giữ đường dẫn này để người mua đang có khiếu nại cũ vẫn có thể chọn hoàn vào ví.
    Route::post('/{id}/disputes/refund-consent', [OrderDisputeController::class, 'acceptWalletRefund'])->whereNumber('id');
});
