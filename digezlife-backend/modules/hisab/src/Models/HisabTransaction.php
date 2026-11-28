<?php

namespace Modules\Hisab\Models;

use Alamia\Core\Shared\Traits\HasExternalId;
use Alamia\Core\Tenant\Models\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class HisabTransaction extends Model
{
    use BelongsToTenant, HasExternalId, HasFactory, SoftDeletes;

    protected $fillable = [
        'external_id',
        'tenant_id',
        'type',
        'amount',
        'currency',
        'category',
        'payment_method',
        'account_id',
        'destination_payment_method',
        'destination_account_id',
        'transfer_type',
        'recipient_name',
        'recipient_user_id',
        'transaction_date',
        'notes',
        'created_by',
    ];

    protected $casts = [
        'amount' => 'float',
        'account_id' => 'integer',
        'destination_account_id' => 'integer',
        'transaction_date' => 'date',
    ];

    protected static function getExternalIdPrefix(): string
    {
        return 'TXN';
    }

    public function account(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(HisabAccount::class, 'account_id');
    }

    public function destinationAccount(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(HisabAccount::class, 'destination_account_id');
    }

    public function creator(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'created_by');
    }

    public function recipientUser(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'recipient_user_id');
    }
}
