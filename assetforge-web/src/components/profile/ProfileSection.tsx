import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Palette,
  Shield,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../context/useAuth';
import { useTheme } from '../../context/useTheme';
import { cn } from '../../lib/utils';
import {
  AVATAR_ALLOWED_EXTENSIONS_LABEL,
  AVATAR_ALLOWED_TYPES,
  AVATAR_MAX_BYTES,
  AVATAR_MAX_DIMENSION,
  AVATAR_MIN_DIMENSION,
  deleteAvatar,
  extractApiError,
  getProfile,
  updatePassword,
  updateProfile,
  uploadAvatar,
} from '../../services/profileService';
import type { ThemeMode, User } from '../../types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/Card';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { UserAvatar } from '../ui/UserAvatar';

const themeOptions: Array<{
  mode: ThemeMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Light', description: 'Crisp high-contrast daylight surfaces', icon: Sun },
  { mode: 'dark', label: 'Dark', description: 'Low-glare palette for extended sessions', icon: Moon },
  { mode: 'system', label: 'System', description: 'Follow your operating system setting', icon: Monitor },
];

function statusBadgeVariant(status?: string): 'success' | 'warning' | 'danger' | 'default' {
  if (status === 'active') return 'success';
  if (status === 'inactive') return 'warning';
  if (status === 'suspended') return 'danger';
  return 'default';
}

function isAllowedAvatarFile(file: File): boolean {
  if (AVATAR_ALLOWED_TYPES.includes(file.type as (typeof AVATAR_ALLOWED_TYPES)[number])) {
    return true;
  }
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

export const ProfileSection: React.FC = () => {
  const { user: authUser, updateUser, clearSession } = useAuth();
  const { theme, resolvedTheme, setTheme, syncing: themeSyncing, syncError: themeSyncError } = useTheme();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<User | null>(authUser);
  const [loadingProfile, setLoadingProfile] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable profile fields
  const [name, setName] = useState<string>(authUser?.name || '');
  const [jobTitle, setJobTitle] = useState<string>(authUser?.job_title || '');
  const [phone, setPhone] = useState<string>(authUser?.phone || '');
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFieldErrors, setProfileFieldErrors] = useState<Record<string, string>>({});

  // Avatar state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [avatarProgress, setAvatarProgress] = useState<number>(0);
  const [uploadingAvatar, setUploadingAvatar] = useState<boolean>(false);
  const [deletingAvatar, setDeletingAvatar] = useState<boolean>(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [avatarSuccess, setAvatarSuccess] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showCurrentPw, setShowCurrentPw] = useState<boolean>(false);
  const [showNewPw, setShowNewPw] = useState<boolean>(false);
  const [showConfirmPw, setShowConfirmPw] = useState<boolean>(false);
  const [savingPassword, setSavingPassword] = useState<boolean>(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<Record<string, string>>({});

  // Expandable permission pills
  const [showAllPermissions, setShowAllPermissions] = useState<boolean>(false);

  const syncFormFromUser = (u: User) => {
    setProfile(u);
    setName(u.name || '');
    setJobTitle(u.job_title || '');
    setPhone(u.phone || '');
  };

  useEffect(() => {
    let cancelled = false;

    getProfile()
      .then((freshUser) => {
        if (cancelled) return;
        syncFormFromUser(freshUser);
        updateUser(freshUser);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const parsed = extractApiError(err, 'Unable to load your profile details.');
        setLoadError(parsed.message);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [updateUser]);

  useEffect(() => {
    return () => {
      if (previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const activeUser = profile || authUser;

  const isProfileDirty = Boolean(
    activeUser &&
      (name.trim() !== (activeUser.name || '').trim() ||
        jobTitle.trim() !== (activeUser.job_title || '').trim() ||
        phone.trim() !== (activeUser.phone || '').trim())
  );

  const clearPendingAvatar = () => {
    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setAvatarProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAvatarSuccess(null);
    setAvatarError(null);
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }

    if (!isAllowedAvatarFile(file)) {
      clearPendingAvatar();
      setAvatarError(`Unsupported file type. Please choose a ${AVATAR_ALLOWED_EXTENSIONS_LABEL} image.`);
      return;
    }

    if (file.size > AVATAR_MAX_BYTES) {
      clearPendingAvatar();
      setAvatarError('Image exceeds the 2 MB maximum upload size enforced by the AssetForge API.');
      return;
    }

    let objectUrl: string | null = null;
    if (typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
    }

    if (previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedFile(file);
    setPreviewUrl(objectUrl);

    // Perform non-blocking client dimension check when browser decodes the image
    if (objectUrl && typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        if (
          img.naturalWidth > 0 &&
          (img.naturalWidth < AVATAR_MIN_DIMENSION ||
            img.naturalHeight < AVATAR_MIN_DIMENSION ||
            img.naturalWidth > AVATAR_MAX_DIMENSION ||
            img.naturalHeight > AVATAR_MAX_DIMENSION)
        ) {
          setAvatarError(
            `Image dimensions (${img.naturalWidth}×${img.naturalHeight}) must be between ${AVATAR_MIN_DIMENSION}×${AVATAR_MIN_DIMENSION} and ${AVATAR_MAX_DIMENSION}×${AVATAR_MAX_DIMENSION} pixels.`
          );
          setSelectedFile(null);
          setPreviewUrl(null);
          if (typeof URL.revokeObjectURL === 'function' && objectUrl) {
            URL.revokeObjectURL(objectUrl);
          }
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        }
      };
      img.src = objectUrl;
    }
  };

  const handleAvatarUpload = async () => {
    if (!selectedFile || uploadingAvatar) return;
    setUploadingAvatar(true);
    setAvatarError(null);
    setAvatarSuccess(null);
    setAvatarProgress(0);

    try {
      const result = await uploadAvatar(selectedFile, (pct) => setAvatarProgress(pct));
      syncFormFromUser(result.user);
      updateUser(result.user);
      clearPendingAvatar();
      setAvatarSuccess(result.message);
    } catch (err: unknown) {
      const parsed = extractApiError(err, 'Unable to upload profile avatar.');
      setAvatarError(parsed.message);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleConfirmAvatarDelete = async () => {
    if (deletingAvatar) return;
    setDeletingAvatar(true);
    setAvatarError(null);
    setAvatarSuccess(null);

    try {
      const result = await deleteAvatar();
      syncFormFromUser(result.user);
      updateUser(result.user);
      clearPendingAvatar();
      setDeleteModalOpen(false);
      setAvatarSuccess(result.message);
    } catch (err: unknown) {
      const parsed = extractApiError(err, 'Unable to remove profile avatar.');
      setAvatarError(parsed.message);
      setDeleteModalOpen(false);
    } finally {
      setDeletingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setProfileFieldErrors({ name: 'Full name is required.' });
      setProfileError('Full name is required.');
      return;
    }

    setSavingProfile(true);
    setProfileSuccess(null);
    setProfileError(null);
    setProfileFieldErrors({});

    try {
      const result = await updateProfile({
        name: trimmedName,
        job_title: jobTitle.trim() ? jobTitle.trim() : null,
        phone: phone.trim() ? phone.trim() : null,
      });
      syncFormFromUser(result.user);
      updateUser(result.user);
      setProfileSuccess(result.message);
    } catch (err: unknown) {
      const parsed = extractApiError(err, 'Failed to save profile changes.');
      setProfileFieldErrors(parsed.fieldErrors);
      setProfileError(parsed.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;

    setPasswordError(null);
    setPasswordFieldErrors({});

    if (newPassword !== confirmPassword) {
      setPasswordFieldErrors({
        password_confirmation: 'New password confirmation does not match.',
      });
      setPasswordError('New password confirmation does not match.');
      return;
    }

    setSavingPassword(true);

    try {
      const result = await updatePassword({
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');

      try {
        sessionStorage.setItem('assetforge_login_notice', result.message);
      } catch {
        // Ignore storage availability issues cleanly
      }
      clearSession();
      navigate('/login', {
        replace: true,
        state: { notice: result.message },
      });
    } catch (err: unknown) {
      const parsed = extractApiError(err, 'Unable to update password.');
      setPasswordFieldErrors(parsed.fieldErrors);
      setPasswordError(parsed.message);
    } finally {
      setSavingPassword(false);
    }
  };

  if (!activeUser && loadingProfile) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-3 py-12 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          <span>Loading your personal profile...</span>
        </CardContent>
      </Card>
    );
  }

  if (!activeUser) {
    return (
      <Card>
        <CardContent className="py-8">
          <div role="alert" className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError || 'Unable to load your profile.'}</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  const permissions = activeUser.permissions || [];
  const visiblePermissions = showAllPermissions ? permissions : permissions.slice(0, 8);

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError} Showing cached session profile information.</span>
        </div>
      )}

      {/* Avatar & Summary Banner */}
      <Card>
        <CardContent className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <UserAvatar
              name={activeUser.name}
              avatarUrl={previewUrl ?? activeUser.avatar_url}
              size="xl"
            />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {activeUser.name}
                </h2>
                <Badge variant={statusBadgeVariant(activeUser.status)} className="capitalize">
                  {activeUser.status}
                </Badge>
                {loadingProfile && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Syncing...
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {activeUser.job_title || 'Team Member'} &bull; {activeUser.email}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {(activeUser.roles || []).map((role) => (
                  <Badge key={role} variant="purple">
                    {role}
                  </Badge>
                ))}
                {activeUser.tenant?.name && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <Building2 className="h-3 w-3 text-indigo-500" />
                    {activeUser.tenant.name}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-start gap-2 md:items-end">
            <input
              ref={fileInputRef}
              id="profile-avatar-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelected}
              className="sr-only"
              aria-label="Choose profile picture"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar || deletingAvatar}
              >
                <Camera className="h-4 w-4" />
                {activeUser.has_avatar ? 'Change Photo' : 'Upload Photo'}
              </Button>
              {activeUser.has_avatar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteModalOpen(true)}
                  disabled={uploadingAvatar || deletingAvatar}
                  className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove Photo
                </Button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              JPG, JPEG, PNG or WebP &bull; Max 2 MB &bull; Normalised to 512&times;512
            </p>
          </div>
        </CardContent>

        {(selectedFile || avatarSuccess || avatarError) && (
          <div className="border-t border-slate-100 dark:border-slate-800 px-6 py-4 space-y-3 bg-slate-50/70 dark:bg-slate-900/50 rounded-b-xl">
            {selectedFile && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <span className="font-semibold">Selected preview:</span> {selectedFile.name} (
                  {Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                  {uploadingAvatar && avatarProgress > 0 && (
                    <span className="ml-2 text-indigo-600 dark:text-indigo-400 font-medium">
                      {avatarProgress}%
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearPendingAvatar}
                    disabled={uploadingAvatar}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAvatarUpload}
                    disabled={uploadingAvatar}
                  >
                    {uploadingAvatar ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        Save Avatar
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {avatarSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{avatarSuccess}</span>
              </div>
            )}

            {avatarError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{avatarError}</span>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Personal Information Form */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Personal Information
            </CardTitle>
            <CardDescription>
              Update your display name, job title, and contact number. Identity identifiers remain
              managed by your administrator.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {profileSuccess && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              {profileError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 px-3 py-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{profileError}</span>
                </div>
              )}

              <Input
                label="Full Name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={255}
                error={profileFieldErrors.name}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Job Title"
                  name="job_title"
                  placeholder="e.g. IT Systems Manager"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  maxLength={100}
                  error={profileFieldErrors.job_title}
                />

                <Input
                  label="Phone Number"
                  name="phone"
                  type="tel"
                  placeholder="e.g. +260 97 123 4567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={30}
                  error={profileFieldErrors.phone}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Input
                    label="Work Email (Read-Only)"
                    name="email"
                    value={activeUser.email}
                    readOnly
                    disabled
                    aria-readonly="true"
                  />
                </div>
                <div>
                  <Input
                    label="Employee Number (Read-Only)"
                    name="employee_number"
                    value={activeUser.employee_number || 'Not assigned'}
                    readOnly
                    disabled
                    aria-readonly="true"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={savingProfile || !isProfileDirty}>
                  {savingProfile ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving Profile...
                    </>
                  ) : (
                    'Save Profile Changes'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Password & Re-authentication Security */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Security &amp; Password
            </CardTitle>
            <CardDescription>
              Changing your password immediately revokes all active Sanctum sessions and requires
              signing in again.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {passwordError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 px-3 py-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              <div className="relative">
                <Input
                  label="Current Password"
                  name="current_password"
                  type={showCurrentPw ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="pr-10"
                  error={passwordFieldErrors.current_password}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((p) => !p)}
                  aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                  aria-pressed={showCurrentPw}
                  className="absolute right-2.5 top-[26px] rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="relative">
                <Input
                  label="New Password"
                  name="password"
                  type={showNewPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="pr-10"
                  error={passwordFieldErrors.password}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((p) => !p)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  aria-pressed={showNewPw}
                  className="absolute right-2.5 top-[26px] rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="relative">
                <Input
                  label="Confirm New Password"
                  name="password_confirmation"
                  type={showConfirmPw ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="pr-10"
                  error={passwordFieldErrors.password_confirmation}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((p) => !p)}
                  aria-label={showConfirmPw ? 'Hide confirm new password' : 'Show confirm new password'}
                  aria-pressed={showConfirmPw}
                  className="absolute right-2.5 top-[26px] rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {showConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Requirements: at least 8 characters including uppercase, lowercase, and numbers,
                different from your current password.
              </p>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
                >
                  {savingPassword ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Updating Password...
                    </>
                  ) : (
                    'Update Password'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Organisation & Roles (Read-Only) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Account &amp; Organisational Assignment
            </CardTitle>
            <CardDescription>
              Tenant isolation, organisational hierarchy, and role permissions assigned to your account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Tenant Workspace</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {activeUser.tenant?.name || 'Not assigned'}
                </dd>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Account Status</dt>
                <dd className="mt-1">
                  <Badge variant={statusBadgeVariant(activeUser.status)} className="capitalize">
                    {activeUser.status}
                  </Badge>
                </dd>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Organisation</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {activeUser.organization?.name || 'Not assigned'}
                </dd>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Company</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {activeUser.company?.name || 'Not assigned'}
                </dd>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Department</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {activeUser.department?.name || 'Not assigned'}
                </dd>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Team</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {activeUser.team?.name || 'Not assigned'}
                </dd>
              </div>
            </dl>

            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Assigned Roles &amp; Permissions ({permissions.length})
                </span>
                {permissions.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPermissions((prev) => !prev)}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {showAllPermissions ? 'Show fewer' : `Show all (${permissions.length})`}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {permissions.length === 0 ? (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    No explicit permissions listed.
                  </span>
                ) : (
                  visiblePermissions.map((perm) => (
                    <span
                      key={perm}
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      {perm}
                    </span>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Appearance & Backend-Synced Theme Preferences */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Appearance &amp; Theme Preference
            </CardTitle>
            <CardDescription>
              Saved to your AssetForge account so your selected theme persists across sessions and
              devices. Active view: <span className="font-medium capitalize">{resolvedTheme}</span>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div role="radiogroup" aria-label="Account theme preference" className="grid grid-cols-1 gap-2.5">
              {themeOptions.map((option) => {
                const Icon = option.icon;
                const selected = theme === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setTheme(option.mode)}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500',
                      selected
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 dark:border-indigo-500'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'flex h-9 w-9 items-center justify-center rounded-lg',
                          selected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        )}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {option.label}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{option.description}</p>
                      </div>
                    </div>
                    {selected && <Badge variant="purple">Active</Badge>}
                  </button>
                );
              })}
            </div>

            {themeSyncing && (
              <div className="flex items-center gap-2 text-xs text-indigo-600 dark:text-indigo-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Saving preference to your account...</span>
              </div>
            )}

            {themeSyncError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{themeSyncError}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Modal
        open={deleteModalOpen}
        onClose={() => !deletingAvatar && setDeleteModalOpen(false)}
        title="Remove Profile Picture"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Your current profile photo will be deleted and your avatar will revert to your initials.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteModalOpen(false)}
              disabled={deletingAvatar}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={handleConfirmAvatarDelete}
              disabled={deletingAvatar}
            >
              {deletingAvatar ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Removing...
                </>
              ) : (
                'Confirm Removal'
              )}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
