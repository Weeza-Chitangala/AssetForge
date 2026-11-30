<?php

return [
    'avatar_disk' => env('PROFILE_AVATAR_DISK', 'local'),
    'avatar_directory' => 'avatars',
    'avatar_max_size_kb' => 2048,
    'avatar_min_dimension' => 64,
    'avatar_max_dimension' => 4096,
    'avatar_output_size' => 512,
    'avatar_url_ttl_minutes' => (int) env('PROFILE_AVATAR_URL_TTL_MINUTES', 1440),
    'default_theme_preference' => 'system',
    'allowed_theme_preferences' => ['light', 'dark', 'system'],
];
