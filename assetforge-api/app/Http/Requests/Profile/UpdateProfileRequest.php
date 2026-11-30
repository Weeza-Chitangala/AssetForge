<?php

namespace App\Http\Requests\Profile;

use Illuminate\Foundation\Http\FormRequest;

class UpdateProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'job_title' => ['sometimes', 'nullable', 'string', 'max:100'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:30', 'regex:/^[0-9+\-\s().]{7,30}$/'],
            // Explicitly block identity, privilege, status, and organisational tampering.
            'id' => ['prohibited'],
            'user_id' => ['prohibited'],
            'email' => ['prohibited'],
            'employee_number' => ['prohibited'],
            'status' => ['prohibited'],
            'role' => ['prohibited'],
            'roles' => ['prohibited'],
            'permissions' => ['prohibited'],
            'tenant_id' => ['prohibited'],
            'organization_id' => ['prohibited'],
            'company_id' => ['prohibited'],
            'department_id' => ['prohibited'],
            'team_id' => ['prohibited'],
            'password' => ['prohibited'],
            'password_confirmation' => ['prohibited'],
            'avatar_path' => ['prohibited'],
            'theme_preference' => ['prohibited'],
        ];
    }

    public function messages(): array
    {
        return [
            'phone.regex' => 'Phone number must be 7 to 30 characters using digits, spaces, +, -, ., or parentheses.',
        ];
    }
}
