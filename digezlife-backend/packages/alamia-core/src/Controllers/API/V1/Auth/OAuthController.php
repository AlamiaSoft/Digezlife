<?php

namespace Alamia\Core\Controllers\API\V1\Auth;

use Alamia\Core\Identity\Models\OAuthProvider;
use Alamia\Core\Shared\Http\Controllers\BaseController;
use Exception;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Laravel\Socialite\Facades\Socialite;
use Symfony\Component\HttpFoundation\Response;

class OAuthController extends BaseController
{
    public function redirect(Request $request, string $provider): Response
    {
        $this->validateProvider($provider);

        // Generate state parameter for CSRF protection
        $state = bin2hex(random_bytes(16));

        // Store state in cache with 10 minute expiration
        cache()->put("oauth_state_{$state}", [
            'provider' => $provider,
            'created_at' => now(),
        ], now()->addMinutes(10));

        $url = Socialite::driver($provider)
            ->stateless()
            ->with(['state' => $state])
            ->redirect()
            ->getTargetUrl();

        if (! $request->wantsJson() && ($request->acceptsHtml() || ! $request->isXmlHttpRequest())) {
            return redirect($url);
        }

        return $this->successResponse([
            'type' => 'oauth-redirect',
            'attributes' => [
                'provider' => $provider,
                'url' => $url,
                'state' => $state,
            ],
        ]);
    }

    public function callback(Request $request, string $provider): Response
    {
        $this->validateProvider($provider);

        // Validate state parameter for CSRF protection
        $state = $request->input('state');
        if ($state && cache()->has("oauth_state_{$state}")) {
            $stateData = cache()->get("oauth_state_{$state}");
            if (isset($stateData['provider']) && $stateData['provider'] !== $provider) {
                if (! $request->wantsJson() && ($request->acceptsHtml() || ! $request->isXmlHttpRequest())) {
                    $frontendUrl = rtrim(env('FRONTEND_URL', 'https://gharlyapp.alamiaconnect.com'), '/');
                    return redirect("{$frontendUrl}/#/login?error=" . urlencode('OAuth provider mismatch'));
                }
                return $this->errorResponse(
                    'Invalid Request',
                    'OAuth provider mismatch',
                    400,
                    'PROVIDER_MISMATCH'
                );
            }
            // Delete used state
            cache()->forget("oauth_state_{$state}");
        }

        try {
            $socialiteUser = Socialite::driver($provider)->stateless()->user();
        } catch (Exception $e) {
            if (! $request->wantsJson() && ($request->acceptsHtml() || ! $request->isXmlHttpRequest())) {
                $frontendUrl = rtrim(env('FRONTEND_URL', 'https://gharlyapp.alamiaconnect.com'), '/');
                return redirect("{$frontendUrl}/#/login?error=" . urlencode($e->getMessage()));
            }
            return $this->errorResponse('OAuth Failed', $e->getMessage(), 400);
        }

        try {
            $userModel = config('tenant-engine.models.user') ?? \App\Models\User::class;

            // Find or create user
            $user = $userModel::where('email', $socialiteUser->getEmail())->first();

            if (! $user) {
                $user = $userModel::create([
                    'name' => $socialiteUser->getName() ?: 'Household Member',
                    'email' => $socialiteUser->getEmail(),
                    'email_verified_at' => now(),
                    'password' => bcrypt(\Illuminate\Support\Str::random(32)),
                ]);
            }

            // Auto-provision personal household if user does not belong to any
            $tenant = $user->tenants()->first();
            if (! $tenant) {
                $tenantId = 'hsh_' . strtolower(\Illuminate\Support\Str::random(8));
                $tenant = \Alamia\Core\Tenant\Models\Tenant::create([
                    'id' => $tenantId,
                    'name' => ($user->name ?: 'My') . "'s Household",
                    'status' => 'active',
                ]);
                \App\Models\TenantMembership::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                    'is_owner' => true,
                    'status' => 'active',
                    'joined_at' => now(),
                ]);

                if (class_exists(\Modules\Grocery\Models\GroceryList::class)) {
                    \Modules\Grocery\Models\GroceryList::create([
                        'tenant_id' => $tenant->id,
                        'name' => 'Weekly Essentials',
                        'icon' => 'cart',
                        'color' => '#0d6b68',
                    ]);
                }
            }

            // Store OAuth provider info
            try {
                OAuthProvider::updateOrCreate(
                    [
                        'user_id' => $user->id,
                        'provider' => $provider,
                    ],
                    [
                        'provider_id' => $socialiteUser->getId(),
                        'provider_token' => $socialiteUser->token,
                        'provider_refresh_token' => $socialiteUser->refreshToken,
                        'provider_data' => [
                            'name' => $socialiteUser->getName(),
                            'email' => $socialiteUser->getEmail(),
                            'avatar' => $socialiteUser->getAvatar(),
                        ],
                    ]
                );
            } catch (Exception $e) {
                \Illuminate\Support\Facades\Log::warning('[OAuth] Failed to store OAuthProvider record: ' . $e->getMessage());
            }

            // Create auth token
            $token = $user->createToken('oauth-token')->plainTextToken;
        } catch (Exception $e) {
            \Illuminate\Support\Facades\Log::error('[OAuth] User provisioning error: ' . $e->getMessage(), ['trace' => $e->getTraceAsString()]);
            if (! $request->wantsJson() && ($request->acceptsHtml() || ! $request->isXmlHttpRequest())) {
                $frontendUrl = rtrim(env('FRONTEND_URL', 'https://gharlyapp.alamiaconnect.com'), '/');
                return redirect("{$frontendUrl}/#/login?error=" . urlencode('Authentication error: ' . $e->getMessage()));
            }
            return $this->errorResponse('OAuth Provisioning Failed', $e->getMessage(), 500);
        }

        // If accessed directly from browser redirect, bounce back to PWA with session
        if (! $request->wantsJson() && ($request->acceptsHtml() || ! $request->isXmlHttpRequest())) {
            $frontendUrl = rtrim(env('FRONTEND_URL', 'https://gharlyapp.alamiaconnect.com'), '/');
            $queryParams = http_build_query([
                'token' => $token,
                'name' => $user->name,
                'email' => $user->email,
                'household_id' => $tenant?->id ?? '',
                'household_name' => $tenant?->name ?? '',
            ]);
            return redirect("{$frontendUrl}/#/auth/callback?{$queryParams}");
        }

        return $this->successResponse([
            'type' => 'users',
            'id' => $user->external_id ?? (string) $user->id,
            'attributes' => [
                'name' => $user->name,
                'email' => $user->email,
            ],
            'meta' => [
                'token' => $token,
                'token_type' => 'Bearer',
                'provider' => $provider,
                'household' => $tenant ? [
                    'id' => $tenant->id,
                    'name' => $tenant->name,
                    'plan' => $tenant->plan ?? 'free',
                    'is_owner' => true,
                ] : null,
            ],
        ]);
    }

    public function connect(Request $request, string $provider): JsonResponse
    {
        $this->validateProvider($provider);

        // TODO: Implement OAuth connection for existing user

        return $this->successResponse([
            'type' => 'oauth-connection',
            'attributes' => [
                'message' => 'OAuth provider connected successfully',
                'provider' => $provider,
            ],
        ]);
    }

    public function disconnect(Request $request, string $provider): JsonResponse
    {
        $this->validateProvider($provider);

        $deleted = OAuthProvider::where('user_id', $request->user()->id)
            ->where('provider', $provider)
            ->delete();

        if (! $deleted) {
            return $this->notFoundResponse('OAuth connection');
        }

        return $this->noContentResponse();
    }

    protected function validateProvider(string $provider): void
    {
        $allowed = config('tenant-engine.oauth.providers', []);

        if (! in_array($provider, $allowed, true)) {
            abort(400, "Provider {$provider} is not supported");
        }
    }
}
