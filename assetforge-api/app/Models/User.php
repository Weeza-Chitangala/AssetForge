<?php

namespace App\Models;

use App\Services\ProfileService;
use App\Traits\LogsTenantActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\URL;
use Laravel\Sanctum\HasApiTokens;
use Spatie\Activitylog\LogOptions;
use Spatie\Activitylog\Traits\LogsActivity;
use Spatie\Permission\Traits\HasRoles;

class User extends Authenticatable
{
    use HasApiTokens;
    use HasFactory;
    use Notifiable;
    use HasRoles;
    use LogsActivity;
    use LogsTenantActivity;

    public const THEME_LIGHT = 'light';

    public const THEME_DARK = 'dark';

    public const THEME_SYSTEM = 'system';

    /** @var array<int, string> */
    public const ALLOWED_THEMES = [
        self::THEME_LIGHT,
        self::THEME_DARK,
        self::THEME_SYSTEM,
    ];

    // Set Spatie default guard for this model to API
    protected $guard_name = 'api';

    protected $fillable = [
        'name',
        'email',
        'password',
        'tenant_id',
        'organization_id',
        'company_id',
        'department_id',
        'team_id',
        'employee_number',
        'job_title',
        'phone',
        'avatar_path',
        'theme_preference',
        'status',
    ];

    protected $hidden = [
        'password',
        'remember_token',
        'avatar_path',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
        ];
    }

    /**
     * Restrict automatic user audit logging to non-secret identity and assignment attributes.
     */
    public function getActivitylogOptions(): LogOptions
    {
        return LogOptions::defaults()
            ->useLogName('user')
            ->logOnly([
                'name',
                'email',
                'tenant_id',
                'organization_id',
                'company_id',
                'department_id',
                'team_id',
                'employee_number',
                'job_title',
                'phone',
                'status',
            ])
            ->logOnlyDirty()
            ->dontSubmitEmptyLogs();
    }

    /**
     * Build a temporary signed relative URL for streaming the user's private avatar.
     */
    public function avatarUrl(): ?string
    {
        if (! is_string($this->avatar_path) || ! ProfileService::isSafeAvatarPath($this->avatar_path)) {
            return null;
        }

        if (! Route::has('api.v1.profile.avatar.show')) {
            return null;
        }

        $ttlMinutes = max(1, (int) config('profile.avatar_url_ttl_minutes', 1440));
        $version = substr(hash('sha256', $this->avatar_path), 0, 16);

        return URL::temporarySignedRoute(
            'api.v1.profile.avatar.show',
            now()->addMinutes($ttlMinutes),
            ['user' => $this->id, 'v' => $version],
            absolute: false
        );
    }

    /**
     * Return the user's persisted theme preference or the configured default fallback.
     */
    public function resolvedThemePreference(): string
    {
        if (is_string($this->theme_preference) && in_array($this->theme_preference, self::ALLOWED_THEMES, true)) {
            return $this->theme_preference;
        }

        return (string) config('profile.default_theme_preference', self::THEME_SYSTEM);
    }

    // Relationships 

    public function tenant()
    {
        return $this->belongsTo(Tenant::class);
    }

    public function organization()
    {
        return $this->belongsTo(Organization::class);
    }

    public function company()
    {
        return $this->belongsTo(Company::class);
    }

    public function department()
    {
        return $this->belongsTo(Department::class);
    }

    public function team()
    {
        return $this->belongsTo(Team::class, 'team_id');
    }

}