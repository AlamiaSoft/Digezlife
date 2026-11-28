<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

class ConsoleRequestLoggerMiddleware
{
    /**
     * Handle an incoming request and log its completion status to container logs.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $enabled = filter_var(env('LOG_HTTP_REQUESTS', false), FILTER_VALIDATE_BOOLEAN)
            || filter_var(env('CONTAINER_LOGS_ENABLED', false), FILTER_VALIDATE_BOOLEAN);

        if (! $enabled) {
            return $next($request);
        }

        $startTime = microtime(true);
        $response = $next($request);
        $duration = round((microtime(true) - $startTime) * 1000, 2);

        $status = $response->getStatusCode();
        $method = $request->method();
        $uri = $request->getRequestUri();
        $ip = $request->ip();

        $logLine = sprintf(
            '[HTTP %d] %s %s (%s ms) [IP: %s]',
            $status,
            $method,
            $uri,
            $duration,
            $ip
        );

        if ($status >= 500) {
            Log::error($logLine);
        } elseif ($status >= 400) {
            Log::warning($logLine);
        } else {
            Log::info($logLine);
        }

        return $response;
    }
}
