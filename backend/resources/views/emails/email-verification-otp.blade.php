<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Verify Your Evac-Route Account</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#1e293b;border-radius:16px;border:1px solid #334155;overflow:hidden;">
          <tr>
            <td style="background-color:#059669;padding:24px 28px;">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#d1fae5;">Household ID &amp; Verification</p>
              <h1 style="margin:6px 0 0;font-size:22px;font-weight:900;letter-spacing:1.5px;color:#ffffff;">EVAC-ROUTE</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px;font-size:16px;font-weight:700;color:#f8fafc;">Welcome, {{ $recipientName }}!</p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                Verify your email address so you can recover your household account and digital evacuation QR code from any phone during an emergency.
              </p>

              <div style="background-color:#0f172a;border:2px solid #10b981;border-radius:12px;padding:20px;text-align:center;margin:0 0 22px;">
                <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#94a3b8;">Verification Code</p>
                <p style="margin:0;font-size:34px;font-weight:900;letter-spacing:10px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;color:#34d399;">
                  {{ $otpCode }}
                </p>
              </div>

              @if($barangay || $qrCodeHash)
              <div style="background-color:#0f172a;border:1px solid #334155;border-radius:10px;padding:14px 16px;margin:0 0 20px;">
                <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#94a3b8;">Saved Household Reference</p>
                @if($barangay)
                <p style="margin:0 0 4px;font-size:13px;color:#e2e8f0;"><strong>Barangay:</strong> {{ $barangay }}</p>
                @endif
                @if($qrCodeHash)
                <p style="margin:0;font-size:13px;color:#e2e8f0;"><strong>Evacuation ID:</strong> <code style="color:#38bdf8;">{{ $qrCodeHash }}</code></p>
                @endif
              </div>
              @endif

              <p style="margin:0;font-size:13px;line-height:1.6;color:#94a3b8;">
                This code expires in <strong style="color:#f8fafc;">{{ $expiresInMinutes }} minutes</strong>. Even before verifying, you can still use the evacuation map and shelter QR code immediately during an emergency.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;border-top:1px solid #334155;background-color:#0f172a;">
              <p style="margin:0;font-size:11px;color:#64748b;text-align:center;">
                Evac-Route Emergency Evacuation &amp; DRRM System • Zamboanga City
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
