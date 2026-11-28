<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('hisab_accounts')) {
            Schema::create('hisab_accounts', function (Blueprint $table) {
                $table->id();
                $table->string('tenant_id')->index();
                $table->string('name');
                $table->string('type', 30)->default('bank'); // cash, bank, wallet, other
                $table->string('institution_name', 100)->nullable();
                $table->string('account_number', 50)->nullable();
                $table->decimal('initial_balance', 15, 2)->default(0.00);
                $table->string('currency', 3)->default('PKR');
                $table->string('color', 30)->nullable();
                $table->string('icon', 50)->nullable();
                $table->boolean('is_default')->default(false);
                $table->boolean('is_archived')->default(false);
                $table->unsignedBigInteger('created_by')->nullable();
                $table->timestamps();
                $table->softDeletes();

                $table->index(['tenant_id', 'is_archived']);
            });
        }

        if (Schema::hasTable('hisab_transactions')) {
            Schema::table('hisab_transactions', function (Blueprint $table) {
                if (! Schema::hasColumn('hisab_transactions', 'account_id')) {
                    $table->unsignedBigInteger('account_id')->nullable()->index()->after('payment_method');
                }
                if (! Schema::hasColumn('hisab_transactions', 'destination_account_id')) {
                    $table->unsignedBigInteger('destination_account_id')->nullable()->index()->after('destination_payment_method');
                }
            });
        }

        // Backfill default accounts for existing tenants if any
        if (Schema::hasTable('tenants') && Schema::hasTable('hisab_accounts')) {
            $tenants = DB::table('tenants')->pluck('id');
            foreach ($tenants as $tId) {
                $hasAccounts = DB::table('hisab_accounts')->where('tenant_id', $tId)->exists();
                if (! $hasAccounts) {
                    $now = now();
                    DB::table('hisab_accounts')->insert([
                        [
                            'tenant_id' => $tId,
                            'name' => 'Cash in Hand',
                            'type' => 'cash',
                            'institution_name' => 'Cash',
                            'initial_balance' => 0.00,
                            'currency' => 'PKR',
                            'color' => '#16a34a',
                            'icon' => 'money-bill-wave',
                            'is_default' => true,
                            'is_archived' => false,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ],
                        [
                            'tenant_id' => $tId,
                            'name' => 'Primary Bank Account',
                            'type' => 'bank',
                            'institution_name' => 'Bank',
                            'initial_balance' => 0.00,
                            'currency' => 'PKR',
                            'color' => '#2563eb',
                            'icon' => 'building-columns',
                            'is_default' => false,
                            'is_archived' => false,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ],
                    ]);
                }
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('hisab_transactions')) {
            Schema::table('hisab_transactions', function (Blueprint $table) {
                if (Schema::hasColumn('hisab_transactions', 'destination_account_id')) {
                    $table->dropColumn('destination_account_id');
                }
                if (Schema::hasColumn('hisab_transactions', 'account_id')) {
                    $table->dropColumn('account_id');
                }
            });
        }

        Schema::dropIfExists('hisab_accounts');
    }
};
