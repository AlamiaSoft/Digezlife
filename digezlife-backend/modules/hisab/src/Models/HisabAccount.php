<?php

namespace Modules\Hisab\Models;

use Alamia\Core\Tenant\Models\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class HisabAccount extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    protected $table = 'hisab_accounts';

    protected $fillable = [
        'tenant_id',
        'name',
        'type', // cash, bank, wallet, other
        'institution_name',
        'account_number',
        'initial_balance',
        'currency',
        'color',
        'icon',
        'is_default',
        'is_archived',
        'created_by',
    ];

    protected $casts = [
        'initial_balance' => 'float',
        'is_default' => 'boolean',
        'is_archived' => 'boolean',
    ];

    public function creator(): \Illuminate\Database\Eloquent\Relations\BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'created_by');
    }

    public function transactions(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(HisabTransaction::class, 'account_id');
    }

    public function destinationTransactions(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(HisabTransaction::class, 'destination_account_id');
    }

    /**
     * Compute current balance based on initial balance plus transactions delta.
     */
    public function calculateBalance(): float
    {
        $tenantId = $this->tenant_id;
        $accountId = $this->id;
        $accountName = strtolower(trim((string) $this->name));
        $accountType = strtolower(trim((string) $this->type));

        // Income where account_id matches OR payment_method matches account name/type
        $income = (float) HisabTransaction::where('tenant_id', $tenantId)
            ->where('type', 'income')
            ->where(function ($q) use ($accountId, $accountName, $accountType) {
                $q->where('account_id', $accountId)
                  ->orWhere(function ($sub) use ($accountName, $accountType) {
                      $sub->whereNull('account_id')
                          ->where(function ($s2) use ($accountName, $accountType) {
                              $s2->whereRaw('LOWER(payment_method) = ?', [$accountName])
                                 ->orWhereRaw('LOWER(payment_method) = ?', [$accountType]);
                          });
                  });
            })
            ->sum('amount');

        // Expenses
        $expense = (float) HisabTransaction::where('tenant_id', $tenantId)
            ->where('type', 'expense')
            ->where(function ($q) use ($accountId, $accountName, $accountType) {
                $q->where('account_id', $accountId)
                  ->orWhere(function ($sub) use ($accountName, $accountType) {
                      $sub->whereNull('account_id')
                          ->where(function ($s2) use ($accountName, $accountType) {
                              $s2->whereRaw('LOWER(payment_method) = ?', [$accountName])
                                 ->orWhereRaw('LOWER(payment_method) = ?', [$accountType]);
                          });
                  });
            })
            ->sum('amount');

        // Transfers Out (including family transfers)
        $transfersOut = (float) HisabTransaction::where('tenant_id', $tenantId)
            ->where('type', 'transfer')
            ->where(function ($q) use ($accountId, $accountName, $accountType) {
                $q->where('account_id', $accountId)
                  ->orWhere(function ($sub) use ($accountName, $accountType) {
                      $sub->whereNull('account_id')
                          ->where(function ($s2) use ($accountName, $accountType) {
                              $s2->whereRaw('LOWER(payment_method) = ?', [$accountName])
                                 ->orWhereRaw('LOWER(payment_method) = ?', [$accountType]);
                          });
                  });
            })
            ->sum('amount');

        // Transfers In (only wallet-to-wallet transfers)
        $transfersIn = (float) HisabTransaction::where('tenant_id', $tenantId)
            ->where('type', 'transfer')
            ->where('transfer_type', '!=', 'family')
            ->where(function ($q) use ($accountId, $accountName, $accountType) {
                $q->where('destination_account_id', $accountId)
                  ->orWhere(function ($sub) use ($accountName, $accountType) {
                      $sub->whereNull('destination_account_id')
                          ->where(function ($s2) use ($accountName, $accountType) {
                              $s2->whereRaw('LOWER(destination_payment_method) = ?', [$accountName])
                                 ->orWhereRaw('LOWER(destination_payment_method) = ?', [$accountType]);
                          });
                  });
            })
            ->sum('amount');

        return round((float) $this->initial_balance + $income - $expense - $transfersOut + $transfersIn, 2);
    }
}
