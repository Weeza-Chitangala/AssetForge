<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Profile\UpdatePasswordRequest;
use App\Http\Requests\Profile\UpdatePreferencesRequest;
use App\Http\Requests\Profile\UpdateProfileRequest;
use App\Http\Requests\Profile\UploadAvatarRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\ProfileService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenApi\Attributes as OA;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;

class ProfileController extends Controller
{
    public function __construct(
        private readonly ProfileService $profileService,
    ) {}

    #[OA\Get(
        path: '/profile',
        summary: 'Retrieve the authenticated user profile',
        responses: [new OA\Response(response: 200, description: 'Authenticated user profile details')]
    )]
    public function show(Request $request): JsonResponse
    {
        $user = $this->profileService->getProfile($request->user());

        return response()->json([
            'success' => true,
            'message' => 'Profile retrieved successfully.',
            'data' => new UserResource($user),
        ]);
    }

    #[OA\Put(
        path: '/profile',
        summary: 'Update permitted personal profile attributes for the authenticated user',
        responses: [new OA\Response(response: 200, description: 'Updated profile details')]
    )]
    public function update(UpdateProfileRequest $request): JsonResponse
    {
        $user = $this->profileService->updateProfile(
            $request->user(),
            $request->safe()->only(['name', 'job_title', 'phone'])
        );

        return response()->json([
            'success' => true,
            'message' => 'Profile updated successfully.',
            'data' => new UserResource($user),
        ]);
    }

    #[OA\Put(
        path: '/profile/password',
        summary: 'Change the authenticated user password and revoke all active sessions',
        responses: [new OA\Response(response: 200, description: 'Password updated and sessions revoked')]
    )]
    public function updatePassword(UpdatePasswordRequest $request): JsonResponse
    {
        $this->profileService->updatePassword(
            $request->user(),
            (string) $request->validated('password')
        );

        return response()->json([
            'success' => true,
            'message' => 'Password updated successfully. All active sessions have been signed out for security. Please sign in again.',
            'data' => [
                'requires_relogin' => true,
            ],
        ]);
    }

    #[OA\Post(
        path: '/profile/avatar',
        summary: 'Upload or replace the authenticated user profile avatar',
        responses: [new OA\Response(response: 200, description: 'Avatar uploaded successfully')]
    )]
    public function uploadAvatar(UploadAvatarRequest $request): JsonResponse
    {
        try {
            $user = $this->profileService->uploadAvatar(
                $request->user(),
                $request->file('avatar')
            );
        } catch (RuntimeException) {
            return response()->json([
                'success' => false,
                'message' => 'Unable to store profile avatar at this time. Your existing avatar was preserved.',
            ], 500);
        }

        return response()->json([
            'success' => true,
            'message' => 'Profile avatar updated successfully.',
            'data' => new UserResource($user),
        ]);
    }

    #[OA\Delete(
        path: '/profile/avatar',
        summary: 'Remove the authenticated user profile avatar',
        responses: [new OA\Response(response: 200, description: 'Avatar removed successfully')]
    )]
    public function deleteAvatar(Request $request): JsonResponse
    {
        $user = $this->profileService->deleteAvatar($request->user());

        return response()->json([
            'success' => true,
            'message' => 'Profile avatar removed successfully.',
            'data' => new UserResource($user),
        ]);
    }

    #[OA\Get(
        path: '/profile/avatar/{user}',
        summary: 'Stream a user profile avatar via a temporary signed URL',
        responses: [
            new OA\Response(response: 200, description: 'Avatar image binary'),
            new OA\Response(response: 403, description: 'Invalid or expired signature'),
            new OA\Response(response: 404, description: 'Avatar not found'),
        ]
    )]
    public function serveAvatar(Request $request, int $user): Response
    {
        abort_if(! $request->hasValidSignature(absolute: false), 403, 'Invalid or expired avatar signature.');

        $targetUser = User::with('tenant')->find($user);
        abort_if(! $targetUser, 404, 'Avatar not found.');

        $asset = $this->profileService->resolveAvatarForDelivery(
            $targetUser,
            (string) $request->query('v', '')
        );

        return response($asset['contents'], 200, [
            'Content-Type' => $asset['mime'],
            'Content-Disposition' => 'inline',
            'Cache-Control' => 'private, max-age=3600',
            'ETag' => '"'.$asset['etag'].'"',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
        ]);
    }

    #[OA\Patch(
        path: '/profile/preferences',
        summary: 'Persist theme preference for the authenticated user',
        responses: [new OA\Response(response: 200, description: 'Preferences updated successfully')]
    )]
    public function updatePreferences(UpdatePreferencesRequest $request): JsonResponse
    {
        $user = $this->profileService->updatePreferences(
            $request->user(),
            (string) $request->validated('theme_preference')
        );

        return response()->json([
            'success' => true,
            'message' => 'Profile preferences updated successfully.',
            'data' => new UserResource($user),
        ]);
    }
}
