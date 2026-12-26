<#
.SYNOPSIS
  Dry-run-by-default production deployment checklist for MeroKitab (Supabase + Cloudinary).
.DESCRIPTION
  Runs Supabase DB push, Edge Function deployments, and Cloudinary storage backfill in dry-run
  mode by default. Pass -Apply to execute live production writes after verifying credentials.
#>
param(
  [switch]$Apply
)

$ErrorActionPreference = "Stop"

Write-Host "=== MeroKitab Production Deployment Checklist ===" -ForegroundColor Cyan
if (-not $Apply) {
  Write-Host "[DRY RUN] Pass -Apply to execute live production commands." -ForegroundColor Yellow
}

$functions = @(
  "payments",
  "notify",
  "account",
  "cloudinary-upload-signature",
  "cloudinary-media-url",
  "cloudinary-delete",
  "softcopy-url",
  "whatsapp-verify",
  "detect-book-image"
)

Write-Host "`n1. Required Supabase Edge Function Secrets (verify in Dashboard or CLI):" -ForegroundColor Green
Write-Host "   supabase secrets set CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=..."
Write-Host "   supabase secrets set ESEWA_BASE_URL=https://epay.esewa.com.np KHALTI_BASE_URL=https://khalti.com"
Write-Host "   supabase secrets set ESEWA_PRODUCT_CODE=... ESEWA_SECRET_KEY=... KHALTI_SECRET_KEY=... KHALTI_WEBHOOK_SECRET=..."
Write-Host "   supabase secrets set ALLOWED_ORIGIN=https://merokitab.com"

Write-Host "`n2. Database Migrations (includes 019..023):" -ForegroundColor Green
if ($Apply) {
  supabase db push
} else {
  Write-Host "   [dry-run] supabase db push --dry-run"
}

Write-Host "`n3. Deploy Edge Functions:" -ForegroundColor Green
$fnArgs = $functions -join " "
if ($Apply) {
  supabase functions deploy @functions
} else {
  Write-Host "   [dry-run] supabase functions deploy $fnArgs"
}

Write-Host "`n4. Backfill Legacy Supabase Storage -> Cloudinary:" -ForegroundColor Green
if ($Apply) {
  node scripts/migrate-storage-to-cloudinary.js --apply
} else {
  Write-Host "   [dry-run] node scripts/migrate-storage-to-cloudinary.js"
}

Write-Host "`n5. Mobile Store Release Reminders:" -ForegroundColor Green
Write-Host "   - Replace Google test AdMob App IDs in app.json (androidAppId, iosAppId)"
Write-Host "   - Configure EXPO_PUBLIC_ADMOB_* unit IDs in EAS production environment"
