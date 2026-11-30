<?php

namespace App\Http\Requests\Profile;

use Illuminate\Foundation\Http\FormRequest;

class UploadAvatarRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    public function rules(): array
    {
        $maxKb = (int) config('profile.avatar_max_size_kb', 2048);
        $minDim = (int) config('profile.avatar_min_dimension', 64);
        $maxDim = (int) config('profile.avatar_max_dimension', 4096);

        return [
            'avatar' => [
                'required',
                'file',
                'image',
                'mimes:jpg,jpeg,png,webp',
                'mimetypes:image/jpeg,image/png,image/webp',
                "max:{$maxKb}",
                "dimensions:min_width={$minDim},min_height={$minDim},max_width={$maxDim},max_height={$maxDim}",
            ],
            'id' => ['prohibited'],
            'user_id' => ['prohibited'],
            'tenant_id' => ['prohibited'],
            'avatar_path' => ['prohibited'],
            'roles' => ['prohibited'],
            'status' => ['prohibited'],
        ];
    }
}
