<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Evac-Route Password Reset</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#1e293b;border-radius:16px;border:1px solid #334155;overflow:hidden;">
          <tr>
            <td style="background-color:#0284c7;padding:24px 28px;">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#e0f2fe;">Zamboanga City • Emergency Evacuation</p>
              <h1 style="margin:6px 0 0;font-size:22px;font-weight:900;letter-spacing:1.5px;color:#ffffff;">EVAC-ROUTE</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px;font-size:16px;font-weight:700;color:#f8fafc;">Hello {{ $recipientName }},</p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                We received a request to reset the password for your Evac-Route account. Enter the 6-digit verification code below in the mobile app:
              </p>

              <div style="background-color:#0f172a;border:2px solid #0284c7;border-radius:12px;padding:20px;text-align:center;margin:0 0 22px;">
                <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#94a3b8;">Password Reset Code</p>
                <p style="margin:0;font-size:34px;font-weight:900;letter-spacing:10px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;color:#38bdf8;">
                  {{ $otpCode }}
                </p>
              </div>

              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#cbd5e1;">
                This code expires in <strong style="color:#f8fafc;">{{ $expiresInMinutes }} minutes</strong> and can only be used once.
              </p>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                If you did not request a password reset, you can safely ignore this email. Your existing password will remain unchanged.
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
