<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Intervention\Image\Drivers\Gd\Driver as GdDriver;
use Intervention\Image\Encoders\JpegEncoder;
use Intervention\Image\Encoders\PngEncoder;
use Intervention\Image\ImageManager;
use RuntimeException;

/**
 * ProfileService
 *
 * Encapsulates self-service personal profile updates, password changes (deferring
 * Sanctum token revocation to UserObserver), private sanitised avatar handling,
 * theme preference persistence, and tenant-scoped audit logging.
 */
class ProfileService
{
    public const SAFE_AVATAR_PATH_PATTERN = '/^avatars\/[A-Za-z0-9\-]+\/[0-9a-fA-F\-]{36}\.(jpg|png|webp)$/';

    /** @var array<int, string> */
    private const PROFILE_RELATIONS = [
        'tenant',
        'organization',
        'company',
        'department',
        'team',
        'roles',
        'permissions',
    ];

    public function __construct(
        private readonly RoleHierarchyService $roleHierarchy,
    ) {}

    public static function isSafeAvatarPath(?string $path): bool
    {
        return is_string($path) && preg_match(self::SAFE_AVATAR_PATH_PATTERN, $path) === 1;
    }

    public function getProfile(User $user): User
    {
        return $user->load(self::PROFILE_RELATIONS);
    }

    /**
     * Update only the caller's permitted personal profile attributes.
     *
     * @param  array<string, mixed>  $validated
     */
    public function updateProfile(User $user, array $validated): User
    {
        $updates = [];

        if (array_key_exists('name', $validated)) {
            $updates['name'] = trim((string) $validated['name']);
        }

        if (array_key_exists('job_title', $validated)) {
            $jobTitle = $validated['job_title'] !== null ? trim((string) $validated['job_title']) : '';
            $updates['job_title'] = $jobTitle !== '' ? $jobTitle : null;
        }

        if (array_key_exists('phone', $validated)) {
            $phone = $validated['phone'] !== null ? trim((string) $validated['phone']) : '';
            $updates['phone'] = $phone !== '' ? $phone : null;
        }

        $user->fill($updates);
        $dirty = $user->getDirty();

        if ($dirty !== []) {
            $previous = Arr::only($user->getOriginal(), array_keys($dirty));

            $user->disableLogging();
            try {
                $user->save();
            } finally {
                $user->enableLogging();
            }

            $this->recordProfileAudit($user, 'profile_updated', 'User updated personal profile', [
                'changed_fields' => array_keys($dirty),
                'old' => $previous,
                'attributes' => $dirty,
            ]);
        }

        return $user->fresh(self::PROFILE_RELATIONS);
    }

    /**
     * Update the authenticated user's password; UserObserver handles Sanctum token revocation.
     */
    public function updatePassword(User $user, string $newPassword): void
    {
        $user->password = $newPassword;
        $user->save();

        $this->recordProfileAudit($user, 'password_changed', 'User changed their password', [
            'ip' => request()?->ip(),
            'user_agent' => request()?->userAgent(),
        ]);
    }

    /**
     * Validate, normalise to 512x512, strip metadata, store privately, and replace avatar safely.
     */
    public function uploadAvatar(User $user, UploadedFile $file): User
    {
        $realPath = $file->getRealPath();
        if (! is_string($realPath) || $realPath === '') {
            throw ValidationException::withMessages([
                'avatar' => ['The uploaded avatar file could not be read.'],
            ]);
        }

        $minDim = (int) config('profile.avatar_min_dimension', 64);
        $maxDim = (int) config('profile.avatar_max_dimension', 4096);
        $outputSize = (int) config('profile.avatar_output_size', 512);

        try {
            $manager = ImageManager::usingDriver(GdDriver::class);
            $image = $manager->decodePath($realPath);
        } catch (\Throwable) {
            throw ValidationException::withMessages([
                'avatar' => ['The uploaded file could not be decoded as a supported image.'],
            ]);
        }

        $width = $image->width();
        $height = $image->height();
        if ($width < $minDim || $height < $minDim || $width > $maxDim || $height > $maxDim) {
            throw ValidationException::withMessages([
                'avatar' => ["Avatar dimensions must be between {$minDim}x{$minDim} and {$maxDim}x{$maxDim} pixels."],
            ]);
        }

        $image->orient()->cover($outputSize, $outputSize);

        $isPng = $file->getMimeType() === 'image/png';
        $encoder = $isPng ? new PngEncoder : new JpegEncoder(quality: 85, strip: true);
        $encoded = $image->encode($encoder);
        $extension = $isPng ? 'png' : 'jpg';
        $outputMime = $isPng ? 'image/png' : 'image/jpeg';

        $directory = trim((string) config('profile.avatar_directory', 'avatars'), '/');
        $tenantSegment = preg_replace('/[^A-Za-z0-9\-]/', '', (string) ($user->tenant_id ?: 'global')) ?: 'global';
        $newPath = sprintf('%s/%s/%s.%s', $directory, $tenantSegment, (string) Str::uuid(), $extension);

        $diskName = (string) config('profile.avatar_disk', 'local');
        $disk = Storage::disk($diskName);
        $stored = $disk->put($newPath, $encoded->toString());

        if ($stored !== true) {
            throw new RuntimeException('Failed to persist profile avatar to private storage.');
        }

        $oldPath = $user->avatar_path;

        try {
            $user->avatar_path = $newPath;
            $user->save();
        } catch (\Throwable $e) {
            try {
                if ($disk->exists($newPath)) {
                    $disk->delete($newPath);
                }
            } catch (\Throwable) {
                // Best-effort rollback of orphan upload on DB error.
            }

            throw $e;
        }

        if (is_string($oldPath) && $oldPath !== '' && $oldPath !== $newPath && self::isSafeAvatarPath($oldPath)) {
            try {
                if ($disk->exists($oldPath)) {
                    $disk->delete($oldPath);
                }
            } catch (\Throwable) {
                // Preserve successful replacement even if old file removal fails.
            }
        }

        $this->recordProfileAudit($user, 'avatar_uploaded', 'User uploaded profile avatar', [
            'replaced_existing' => is_string($oldPath) && $oldPath !== '',
            'mime_type' => $outputMime,
            'ip' => request()?->ip(),
            'user_agent' => request()?->userAgent(),
        ]);

        return $user->fresh(self::PROFILE_RELATIONS);
    }

    /**
     * Remove the authenticated user's avatar reference and safely clean up private storage.
     */
    public function deleteAvatar(User $user): User
    {
        $oldPath = $user->avatar_path;

        if (! is_string($oldPath) || $oldPath === '') {
            return $user->load(self::PROFILE_RELATIONS);
        }

        $user->avatar_path = null;
        $user->save();

        if (self::isSafeAvatarPath($oldPath)) {
            $disk = Storage::disk((string) config('profile.avatar_disk', 'local'));
            try {
                if ($disk->exists($oldPath)) {
                    $disk->delete($oldPath);
                }
            } catch (\Throwable) {
                // Reference is already cleared; missing/unreadable old file is safe to ignore.
            }
        }

        $this->recordProfileAudit($user, 'avatar_deleted', 'User deleted profile avatar', [
            'ip' => request()?->ip(),
            'user_agent' => request()?->userAgent(),
        ]);

        return $user->fresh(self::PROFILE_RELATIONS);
    }

    /**
     * Resolve and authorise streaming bytes for a signed avatar delivery request.
     *
     * @return array{contents: string, mime: string, etag: string}
     */
    public function resolveAvatarForDelivery(User $user, string $version): array
    {
        abort_if($user->status !== 'active', 404, 'Avatar not found.');

        if (! $this->roleHierarchy->isSuperUser($user)) {
            $tenant = $user->tenant;
            abort_if(! $tenant || $tenant->status !== 'active', 404, 'Avatar not found.');
        }

        abort_if(! is_string($user->avatar_path) || ! self::isSafeAvatarPath($user->avatar_path), 404, 'Avatar not found.');

        $expectedVersion = substr(hash('sha256', $user->avatar_path), 0, 16);
        abort_if($version === '' || ! hash_equals($expectedVersion, $version), 404, 'Avatar not found.');

        $disk = Storage::disk((string) config('profile.avatar_disk', 'local'));
        abort_if(! $disk->exists($user->avatar_path), 404, 'Avatar not found.');

        $contents = $disk->get($user->avatar_path);
        abort_if(! is_string($contents), 404, 'Avatar not found.');

        $extension = strtolower(pathinfo($user->avatar_path, PATHINFO_EXTENSION));
        $mime = match ($extension) {
            'png' => 'image/png',
            'webp' => 'image/webp',
            default => 'image/jpeg',
        };

        return [
            'contents' => $contents,
            'mime' => $mime,
            'etag' => sha1($user->avatar_path.'|'.strlen($contents)),
        ];
    }

    /**
     * Persist the authenticated user's theme preference.
     */
    public function updatePreferences(User $user, string $themePreference): User
    {
        $previousTheme = $user->resolvedThemePreference();

        if ($user->theme_preference !== $themePreference) {
            $user->theme_preference = $themePreference;
            $user->save();

            $this->recordProfileAudit($user, 'theme_preference_updated', 'User updated theme preference', [
                'previous_theme' => $previousTheme,
                'new_theme' => $themePreference,
            ]);
        }

        return $user->fresh(self::PROFILE_RELATIONS);
    }

    /**
     * Record a tenant-scoped profile activity entry without exposing secrets or raw file paths.
     *
     * @param  array<string, mixed>  $extraProperties
     */
    private function recordProfileAudit(User $user, string $event, string $description, array $extraProperties = []): void
    {
        $properties = array_merge([
            'tenant_id' => $user->tenant_id !== null ? (string) $user->tenant_id : null,
        ], $extraProperties);

        if ($this->roleHierarchy->isSuperUser($user)) {
            $properties['causer_is_super_user'] = true;
        }

        activity('profile')
            ->performedOn($user)
            ->causedBy($user)
            ->event($event)
            ->withProperties($properties)
            ->log($description);
    }
}
