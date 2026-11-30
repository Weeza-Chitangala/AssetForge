<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Department;
use App\Models\Organization;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Mockery;
use Spatie\Activitylog\Models\Activity;
use Tests\TestCase;

class Phase3ProfileManagementTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Tenant $otherTenant;

    private User $userA;

    private User $userB;

    private string $plainTokenA;

    private string $plainTokenB;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->tenant = Tenant::create([
            'name' => 'Acme Holdings',
            'slug' => 'acme-holdings',
            'email' => 'ops@acme.test',
            'status' => 'active',
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Globex Ltd',
            'slug' => 'globex-ltd',
            'email' => 'ops@globex.test',
            'status' => 'active',
        ]);

        $org = Organization::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Acme Group',
            'code' => 'ACME',
            'status' => 'active',
        ]);

        $company = Company::create([
            'organization_id' => $org->id,
            'name' => 'Acme Zambia',
            'code' => 'ACZM',
            'status' => 'active',
        ]);

        $department = Department::create([
            'company_id' => $company->id,
            'name' => 'IT Operations',
            'code' => 'ITOPS',
            'status' => 'active',
        ]);

        $this->userA = User::create([
            'name' => 'Alice Banda',
            'email' => 'alice@acme.test',
            'password' => Hash::make('Password123!'),
            'tenant_id' => $this->tenant->id,
            'organization_id' => $org->id,
            'company_id' => $company->id,
            'department_id' => $department->id,
            'employee_number' => 'EMP-001',
            'job_title' => 'IT Technician',
            'status' => 'active',
        ]);
        $this->userA->assignRole('Technician');

        $this->userB = User::create([
            'name' => 'Bob Phiri',
            'email' => 'bob@globex.test',
            'password' => Hash::make('Password123!'),
            'tenant_id' => $this->otherTenant->id,
            'employee_number' => 'EMP-900',
            'job_title' => 'Auditor',
            'status' => 'active',
        ]);
        $this->userB->assignRole('Auditor');

        $this->plainTokenA = $this->userA->createToken('device-a')->plainTextToken;
        $this->plainTokenB = $this->userB->createToken('device-b')->plainTextToken;
    }

    /**
     * @return array<string, string>
     */
    private function authHeaders(string $token): array
    {
        $this->app['auth']->forgetGuards();
        $this->app->forgetInstance('current_tenant_id');

        return [
            'Accept' => 'application/json',
            'Authorization' => "Bearer {$token}",
        ];
    }

    public function test_authenticated_user_can_retrieve_own_profile_with_default_theme_and_no_secrets(): void
    {
        $this->getJson('/api/v1/profile')->assertUnauthorized();

        $profileRes = $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->getJson('/api/v1/profile')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.id', $this->userA->id)
            ->assertJsonPath('data.name', 'Alice Banda')
            ->assertJsonPath('data.email', 'alice@acme.test')
            ->assertJsonPath('data.employee_number', 'EMP-001')
            ->assertJsonPath('data.job_title', 'IT Technician')
            ->assertJsonPath('data.phone', null)
            ->assertJsonPath('data.avatar_url', null)
            ->assertJsonPath('data.has_avatar', false)
            ->assertJsonPath('data.theme_preference', 'system')
            ->assertJsonPath('data.department.name', 'IT Operations');

        $data = $profileRes->json('data');
        $this->assertArrayNotHasKey('password', $data);
        $this->assertArrayNotHasKey('remember_token', $data);
        $this->assertArrayNotHasKey('avatar_path', $data);

        // Auth /me and /login remain backwards-compatible and include the new safe keys
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('data.theme_preference', 'system')
            ->assertJsonPath('data.has_avatar', false)
            ->assertJsonMissingPath('data.avatar_path')
            ->assertJsonMissingPath('data.password');

        $this->postJson('/api/v1/auth/login', [
            'email' => 'alice@acme.test',
            'password' => 'Password123!',
        ])->assertOk()
            ->assertJsonPath('data.user.theme_preference', 'system')
            ->assertJsonMissingPath('data.user.avatar_path');
    }

    public function test_authenticated_user_can_update_permitted_fields_without_affecting_other_users(): void
    {
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile', [
                'name' => 'Alice M. Banda',
                'job_title' => 'Senior Systems Engineer',
                'phone' => '+260 97 123 4567',
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Alice M. Banda')
            ->assertJsonPath('data.job_title', 'Senior Systems Engineer')
            ->assertJsonPath('data.phone', '+260 97 123 4567');

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->patchJson('/api/v1/profile', [
                'phone' => null,
            ])
            ->assertOk()
            ->assertJsonPath('data.phone', null)
            ->assertJsonPath('data.name', 'Alice M. Banda');

        // User B remains untouched
        $this->userB->refresh();
        $this->assertSame('Bob Phiri', $this->userB->name);
        $this->assertNull($this->userB->phone);
    }

    public function test_attempts_to_modify_protected_or_privilege_fields_via_profile_are_rejected(): void
    {
        $tamperedPayloads = [
            ['email' => 'hijacked@acme.test'],
            ['employee_number' => 'EMP-999'],
            ['roles' => ['Super User']],
            ['role' => 'Administrator'],
            ['permissions' => ['users.delete']],
            ['tenant_id' => $this->otherTenant->id],
            ['organization_id' => '00000000-0000-0000-0000-000000000000'],
            ['company_id' => '00000000-0000-0000-0000-000000000000'],
            ['department_id' => '00000000-0000-0000-0000-000000000000'],
            ['team_id' => '00000000-0000-0000-0000-000000000000'],
            ['status' => 'suspended'],
            ['password' => 'NewSecret123!'],
            ['avatar_path' => 'avatars/fake.jpg'],
            ['theme_preference' => 'dark'],
            ['user_id' => $this->userB->id],
            ['id' => $this->userB->id],
        ];

        foreach ($tamperedPayloads as $payload) {
            $this->withHeaders($this->authHeaders($this->plainTokenA))
                ->putJson('/api/v1/profile', array_merge(['name' => 'Alice Banda'], $payload))
                ->assertStatus(422);
        }

        $this->userA->refresh();
        $this->assertSame('alice@acme.test', $this->userA->email);
        $this->assertSame('EMP-001', $this->userA->employee_number);
        $this->assertSame('active', $this->userA->status);
        $this->assertSame(['Technician'], $this->userA->getRoleNames()->values()->all());
        $this->assertSame($this->tenant->id, $this->userA->tenant_id);
        $this->assertNull($this->userA->avatar_path);

        // Inactive/suspended session enforcement remains active
        $this->userA->update(['status' => 'suspended']);
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->getJson('/api/v1/profile')
            ->assertUnauthorized();
    }

    public function test_password_change_requires_current_password_hashes_and_revokes_all_sanctum_tokens(): void
    {
        $secondTokenA = $this->userA->createToken('second-device')->plainTextToken;
        $this->assertSame(2, $this->userA->tokens()->count());

        // Incorrect current password is rejected without revoking active tokens
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile/password', [
                'current_password' => 'WrongPassword123!',
                'password' => 'NewStrongPass9!',
                'password_confirmation' => 'NewStrongPass9!',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['current_password']);

        $this->assertSame(2, $this->userA->tokens()->count());

        // Confirmation mismatch and weak passwords rejected
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile/password', [
                'current_password' => 'Password123!',
                'password' => 'weakpass',
                'password_confirmation' => 'mismatch',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['password']);

        // Valid password change succeeds and UserObserver revokes ALL tokens across devices
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile/password', [
                'current_password' => 'Password123!',
                'password' => 'NewStrongPass9!',
                'password_confirmation' => 'NewStrongPass9!',
            ])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.requires_relogin', true)
            ->assertJsonMissing(['NewStrongPass9!']);

        $this->userA->refresh();
        $this->assertNotSame('NewStrongPass9!', $this->userA->password);
        $this->assertTrue(Hash::check('NewStrongPass9!', $this->userA->password));
        $this->assertSame(0, $this->userA->tokens()->count());

        // Previous tokens are rejected across every session
        $this->withHeaders($this->authHeaders($this->plainTokenA))->getJson('/api/v1/profile')->assertUnauthorized();
        $this->withHeaders($this->authHeaders($secondTokenA))->getJson('/api/v1/auth/me')->assertUnauthorized();

        // User must authenticate with new credentials
        $this->postJson('/api/v1/auth/login', [
            'email' => 'alice@acme.test',
            'password' => 'Password123!',
        ])->assertStatus(422);

        $this->postJson('/api/v1/auth/login', [
            'email' => 'alice@acme.test',
            'password' => 'NewStrongPass9!',
        ])->assertOk();
    }

    public function test_password_change_rate_limiter_enforces_limit(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->withHeaders($this->authHeaders($this->plainTokenA))
                ->putJson('/api/v1/profile/password', [
                    'current_password' => 'WrongPass1!',
                    'password' => 'NewStrongPass9!',
                    'password_confirmation' => 'NewStrongPass9!',
                ])
                ->assertStatus(422);
        }

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile/password', [
                'current_password' => 'WrongPass1!',
                'password' => 'NewStrongPass9!',
                'password_confirmation' => 'NewStrongPass9!',
            ])
            ->assertStatus(429);
    }

    public function test_avatar_upload_normalises_to_512px_uses_generated_filename_and_streams_signed_url(): void
    {
        Storage::fake('local');

        $upload = UploadedFile::fake()->image('../evil-original-name.jpg', 960, 640);

        $response = $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->post('/api/v1/profile/avatar', ['avatar' => $upload])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.has_avatar', true);

        $signedUrl = (string) $response->json('data.avatar_url');
        $this->assertStringStartsWith("/api/v1/profile/avatar/{$this->userA->id}", $signedUrl);
        $this->assertArrayNotHasKey('avatar_path', $response->json('data'));

        $this->userA->refresh();
        $storedPath = (string) $this->userA->avatar_path;
        $this->assertStringStartsWith("avatars/{$this->tenant->id}/", $storedPath);
        $this->assertStringEndsWith('.jpg', $storedPath);
        $this->assertStringNotContainsString('evil-original-name', $storedPath);
        Storage::disk('local')->assertExists($storedPath);

        // Verify stored image was resized/cropped to exactly 512x512
        $imageInfo = getimagesizefromstring((string) Storage::disk('local')->get($storedPath));
        $this->assertIsArray($imageInfo);
        $this->assertSame(512, $imageInfo[0]);
        $this->assertSame(512, $imageInfo[1]);
        $this->assertSame('image/jpeg', $imageInfo['mime']);

        // Verify signed delivery headers & bytes
        $streamResponse = $this->get($signedUrl);
        $streamResponse->assertOk();
        $streamResponse->assertHeader('Content-Type', 'image/jpeg');
        $streamResponse->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('sandbox', (string) $streamResponse->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString('private', (string) $streamResponse->headers->get('Cache-Control'));

        // Verify PNG upload also normalises cleanly to 512x512 PNG
        $pngUpload = UploadedFile::fake()->image('portrait.png', 200, 300);
        $pngRes = $this->withHeaders($this->authHeaders($this->plainTokenB))
            ->post('/api/v1/profile/avatar', ['avatar' => $pngUpload])
            ->assertOk();

        $pngUrl = (string) $pngRes->json('data.avatar_url');
        $this->get($pngUrl)->assertOk()->assertHeader('Content-Type', 'image/png');
    }

    public function test_avatar_validation_rejects_invalid_files_oversized_files_small_images_and_guests(): void
    {
        Storage::fake('local');

        $this->postJson('/api/v1/profile/avatar', [])->assertUnauthorized();
        $this->deleteJson('/api/v1/profile/avatar')->assertUnauthorized();

        // Non-image / disguised script payload
        $fakePhp = UploadedFile::fake()->createWithContent('shell.php', '<?php echo "hi"; ?>');
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->postJson('/api/v1/profile/avatar', ['avatar' => $fakePhp])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['avatar']);

        // Disguised SVG payload
        $fakeSvg = UploadedFile::fake()->createWithContent('avatar.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->postJson('/api/v1/profile/avatar', ['avatar' => $fakeSvg])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['avatar']);

        // Too small (< 64px)
        $tooSmall = UploadedFile::fake()->image('tiny.jpg', 32, 32);
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->postJson('/api/v1/profile/avatar', ['avatar' => $tooSmall])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['avatar']);

        // Oversized (> 2048 KB)
        $oversized = UploadedFile::fake()->create('huge.jpg', 2200, 'image/jpeg');
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->postJson('/api/v1/profile/avatar', ['avatar' => $oversized])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['avatar']);
    }

    public function test_avatar_replacement_preserves_old_avatar_if_storage_write_fails_and_cleans_up_on_success(): void
    {
        $realDisk = Storage::fake('local');

        $firstRes = $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->post('/api/v1/profile/avatar', [
                'avatar' => UploadedFile::fake()->image('first.jpg', 256, 256),
            ])
            ->assertOk();

        $this->userA->refresh();
        $firstPath = (string) $this->userA->avatar_path;
        $firstSignedUrl = (string) $firstRes->json('data.avatar_url');
        $this->assertTrue($realDisk->exists($firstPath));

        // Simulate storage write failure during replacement
        $failingDisk = Mockery::mock($realDisk)->makePartial();
        $failingDisk->shouldReceive('put')->once()->andReturn(false);
        Storage::set('local', $failingDisk);

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->postJson('/api/v1/profile/avatar', [
                'avatar' => UploadedFile::fake()->image('second.jpg', 256, 256),
            ])
            ->assertStatus(500)
            ->assertJsonPath('success', false);

        // Restore working disk and confirm original avatar & DB reference stayed intact
        Storage::set('local', $realDisk);
        $this->userA->refresh();
        $this->assertSame($firstPath, $this->userA->avatar_path);
        $this->assertTrue($realDisk->exists($firstPath));
        $this->get($firstSignedUrl)->assertOk();

        // Now perform a successful replacement and confirm old file & old signed URL are retired
        $secondRes = $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->post('/api/v1/profile/avatar', [
                'avatar' => UploadedFile::fake()->image('second.jpg', 256, 256),
            ])
            ->assertOk();

        $this->userA->refresh();
        $secondPath = (string) $this->userA->avatar_path;
        $secondSignedUrl = (string) $secondRes->json('data.avatar_url');

        $this->assertNotSame($firstPath, $secondPath);
        $this->assertFalse($realDisk->exists($firstPath));
        $this->assertTrue($realDisk->exists($secondPath));
        $this->get($firstSignedUrl)->assertNotFound();
        $this->get($secondSignedUrl)->assertOk();
    }

    public function test_avatar_deletion_signature_validation_and_traversal_guards(): void
    {
        Storage::fake('local');

        $uploadRes = $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->post('/api/v1/profile/avatar', [
                'avatar' => UploadedFile::fake()->image('user-a.jpg', 256, 256),
            ])
            ->assertOk();

        $this->userA->refresh();
        $storedPathA = (string) $this->userA->avatar_path;
        $signedUrlA = (string) $uploadRes->json('data.avatar_url');

        // User B deleting their own avatar cannot remove User A's avatar
        $this->withHeaders($this->authHeaders($this->plainTokenB))
            ->deleteJson('/api/v1/profile/avatar')
            ->assertOk();
        Storage::disk('local')->assertExists($storedPathA);

        // Tampered, unsigned, or expired URLs (including non-existent user IDs) are rejected with 403
        $this->get($signedUrlA.'tampered')->assertForbidden();
        $this->get('/api/v1/profile/avatar/999999')->assertForbidden();

        $expiredUrl = URL::temporarySignedRoute(
            'api.v1.profile.avatar.show',
            now()->subMinute(),
            ['user' => $this->userA->id, 'v' => substr(hash('sha256', $storedPathA), 0, 16)],
            absolute: false
        );
        $this->get($expiredUrl)->assertForbidden();

        // Arbitrary path traversal value stored in DB cannot be served even with a valid signature
        $this->userB->forceFill(['avatar_path' => '../../.env'])->save();
        $this->userB->refresh();
        $this->assertNull($this->userB->avatarUrl());

        $forgedTraversalUrl = URL::temporarySignedRoute(
            'api.v1.profile.avatar.show',
            now()->addMinutes(5),
            ['user' => $this->userB->id, 'v' => substr(hash('sha256', '../../.env'), 0, 16)],
            absolute: false
        );
        $this->get($forgedTraversalUrl)->assertNotFound();

        // User A deletes their own avatar cleanly
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->deleteJson('/api/v1/profile/avatar')
            ->assertOk()
            ->assertJsonPath('data.has_avatar', false)
            ->assertJsonPath('data.avatar_url', null);

        $this->userA->refresh();
        $this->assertNull($this->userA->avatar_path);
        Storage::disk('local')->assertMissing($storedPathA);
        $this->get($signedUrlA)->assertNotFound();
    }

    public function test_theme_preferences_validate_values_persist_and_isolate_users(): void
    {
        foreach (['light', 'dark', 'system'] as $mode) {
            $this->withHeaders($this->authHeaders($this->plainTokenA))
                ->patchJson('/api/v1/profile/preferences', ['theme_preference' => $mode])
                ->assertOk()
                ->assertJsonPath('data.theme_preference', $mode);
        }

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->patchJson('/api/v1/profile/preferences', ['theme_preference' => 'dark'])
            ->assertOk();

        // Invalid values and cross-user tampering rejected
        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->patchJson('/api/v1/profile/preferences', ['theme_preference' => 'midnight-blue'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['theme_preference']);

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->patchJson('/api/v1/profile/preferences', [
                'theme_preference' => 'light',
                'user_id' => $this->userB->id,
            ])
            ->assertStatus(422);

        $this->userA->refresh();
        $this->userB->refresh();
        $this->assertSame('dark', $this->userA->theme_preference);
        $this->assertNull($this->userB->theme_preference);
        $this->assertSame('system', $this->userB->resolvedThemePreference());

        $this->withHeaders($this->authHeaders($this->plainTokenB))
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('data.theme_preference', 'system');
    }

    public function test_profile_audit_logs_record_expected_events_without_exposing_secrets_or_paths(): void
    {
        Storage::fake('local');
        Activity::query()->delete();

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile', ['name' => 'Alice Updated', 'phone' => '+260 97 555 0000'])
            ->assertOk();

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->patchJson('/api/v1/profile/preferences', ['theme_preference' => 'dark'])
            ->assertOk();

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->post('/api/v1/profile/avatar', ['avatar' => UploadedFile::fake()->image('pic.jpg', 200, 200)])
            ->assertOk();

        $this->userA->refresh();
        $avatarPath = (string) $this->userA->avatar_path;

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->deleteJson('/api/v1/profile/avatar')
            ->assertOk();

        $this->withHeaders($this->authHeaders($this->plainTokenA))
            ->putJson('/api/v1/profile/password', [
                'current_password' => 'Password123!',
                'password' => 'AuditSecret9!',
                'password_confirmation' => 'AuditSecret9!',
            ])
            ->assertOk();

        $profileEvents = Activity::query()
            ->where('log_name', 'profile')
            ->pluck('event')
            ->all();

        $this->assertEqualsCanonicalizing([
            'profile_updated',
            'theme_preference_updated',
            'avatar_uploaded',
            'avatar_deleted',
            'password_changed',
        ], $profileEvents);

        // Avoid duplicate user updated log for self-service profile edits
        $this->assertSame(0, Activity::query()->where('log_name', 'user')->count());

        // UserObserver logged token revocation in auth log
        $this->assertTrue(
            Activity::query()->where('log_name', 'auth')->where('event', 'tokens_revoked')->exists()
        );

        // No secrets, tokens, hashes, or internal storage paths appear in any activity record
        $allActivities = Activity::query()->get();
        foreach ($allActivities as $entry) {
            $this->assertSame($this->tenant->id, $entry->getExtraProperty('tenant_id'));
            $serialized = json_encode($entry->properties?->toArray() ?? [], JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString('Password123!', $serialized);
            $this->assertStringNotContainsString('AuditSecret9!', $serialized);
            $this->assertStringNotContainsString($this->userA->password, $serialized);
            $this->assertStringNotContainsString($this->plainTokenA, $serialized);
            if ($avatarPath !== '') {
                $this->assertStringNotContainsString($avatarPath, $serialized);
                $this->assertStringNotContainsString('avatars/', $serialized);
            }
        }
    }
}
