import { mkdir, writeFile } from "node:fs/promises";
import { layout } from "../app/api/mail.mjs";

// Only fixed strings enter the template. Go evaluates the account language and
// Supabase's verification URL at delivery time. Unknown languages use English.
export const emails = {
  confirmation: {
    en: ["Verify your email", "Confirm your email address to finish creating your Rent Tracker account.", "Verify email", "If you didn’t sign up for Rent Tracker, you can ignore this email."],
    vi: ["Xác minh email", "Xác nhận địa chỉ email để hoàn tất việc tạo tài khoản Rent Tracker.", "Xác minh email", "Nếu bạn không đăng ký Rent Tracker, hãy bỏ qua email này."],
    "zh-CN": ["验证邮箱", "请确认你的邮箱地址，完成 Rent Tracker 账号注册。", "验证邮箱", "如果你没有注册 Rent Tracker，请忽略此邮件。"],
    ja: ["メールアドレスの確認", "メールアドレスを確認すると、Rent Tracker のアカウント登録が完了します。", "メールアドレスを確認", "登録した覚えがない場合は、このメールを破棄してください。"],
    ko: ["이메일 인증", "이메일 주소를 인증하면 Rent Tracker 계정 등록이 완료됩니다.", "이메일 인증하기", "Rent Tracker에 가입하지 않으셨다면 이 메일을 무시하세요."],
  },
  recovery: {
    en: ["Reset your password", "Choose a new password for your Rent Tracker account, then sign in with it. If this link expires, request a new one from the sign-in page.", "Reset password", "If you didn’t request a reset, ignore this email. Your password will stay the same."],
    vi: ["Đặt lại mật khẩu", "Chọn mật khẩu mới cho tài khoản Rent Tracker, sau đó dùng mật khẩu mới để đăng nhập. Nếu liên kết hết hạn, hãy yêu cầu liên kết mới trên trang đăng nhập.", "Đặt lại mật khẩu", "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này. Mật khẩu của bạn sẽ không thay đổi."],
    "zh-CN": ["重置密码", "请为 Rent Tracker 账号设置新密码，然后使用新密码登录。如果链接已过期，请在登录页面获取新链接。", "重置密码", "如果你没有申请重置密码，请忽略此邮件。你的密码不会改变。"],
    ja: ["パスワードの再設定", "Rent Tracker の新しいパスワードを設定し、そのパスワードでログインしてください。リンクの期限が切れた場合は、ログイン画面から新しいリンクをリクエストしてください。", "パスワードを再設定", "心当たりがない場合は、このメールを破棄してください。パスワードは変更されません。"],
    ko: ["비밀번호 재설정", "Rent Tracker 계정의 새 비밀번호를 설정한 다음 새 비밀번호로 로그인하세요. 링크가 만료되면 로그인 화면에서 새 링크를 요청하세요.", "비밀번호 재설정", "재설정을 요청하지 않으셨다면 이 메일을 무시하세요. 비밀번호는 변경되지 않습니다."],
  },
  email_change: {
    en: ["Confirm your email change", "To use {{ .NewEmail }} for Rent Tracker, confirm the change in both your current and new inboxes.", "Confirm email change", "If you didn’t request this change, don’t confirm it. Open Rent Tracker and change your password."],
    vi: ["Xác nhận thay đổi email", "Để dùng {{ .NewEmail }} cho Rent Tracker, hãy xác nhận thay đổi trong cả hộp thư hiện tại và hộp thư mới.", "Xác nhận thay đổi", "Nếu bạn không yêu cầu thay đổi, đừng xác nhận. Hãy mở Rent Tracker và đổi mật khẩu."],
    "zh-CN": ["确认更改邮箱", "要使用 {{ .NewEmail }} 登录 Rent Tracker，请在当前邮箱和新邮箱中分别确认更改。", "确认更改邮箱", "如果你没有申请更改，请勿确认。请打开 Rent Tracker 并修改密码。"],
    ja: ["メールアドレス変更の確認", "Rent Tracker で {{ .NewEmail }} を使用するには、現在と変更後の両方のメールアドレスに届いたメールで変更を確認してください。", "変更を確認", "心当たりがない場合は、確認ボタンを押さず、Rent Tracker を開いてパスワードを変更してください。"],
    ko: ["이메일 변경 확인", "Rent Tracker에서 {{ .NewEmail }} 주소를 사용하려면 현재 이메일과 새 이메일의 받은편지함에서 각각 변경을 확인하세요.", "이메일 변경 확인", "직접 요청하지 않으셨다면 확인 버튼을 누르지 말고 Rent Tracker에서 비밀번호를 변경하세요."],
  },
  password_changed_notification: {
    en: ["Your password changed", "Your new password is now active. Use it the next time you sign in to Rent Tracker.", null, "If you didn’t make this change, open Rent Tracker and select Reset password right away."],
    vi: ["Mật khẩu đã thay đổi", "Mật khẩu mới đã có hiệu lực. Hãy dùng mật khẩu này khi đăng nhập Rent Tracker lần tới.", null, "Nếu bạn không thực hiện thay đổi này, hãy mở Rent Tracker và chọn Đặt lại mật khẩu ngay."],
    "zh-CN": ["密码已更改", "新密码已生效。下次登录 Rent Tracker 时请使用新密码。", null, "如果不是你本人操作，请立即打开 Rent Tracker 并选择重置密码。"],
    ja: ["パスワードが変更されました", "次回 Rent Tracker にログインするときは、新しいパスワードを使用してください。", null, "心当たりがない場合は、すぐに Rent Tracker を開いてパスワードを再設定してください。"],
    ko: ["비밀번호가 변경되었습니다", "다음에 Rent Tracker에 로그인할 때 새 비밀번호를 사용하세요.", null, "직접 변경하지 않으셨다면 즉시 Rent Tracker를 열고 비밀번호를 재설정하세요."],
  },
  email_changed_notification: {
    en: ["Your sign-in email changed", "Your Rent Tracker account now uses a different email address. We sent this notice to your previous address.", null, "If this wasn’t you, secure your inbox immediately. If you’re still signed in to Rent Tracker, change your password in Settings."],
    vi: ["Email đăng nhập đã thay đổi", "Tài khoản Rent Tracker của bạn hiện dùng địa chỉ email khác. Thông báo này được gửi đến địa chỉ cũ.", null, "Nếu bạn không thực hiện thay đổi này, hãy bảo vệ tài khoản email ngay. Nếu vẫn đang đăng nhập Rent Tracker, hãy đổi mật khẩu trong phần Cài đặt."],
    "zh-CN": ["登录邮箱已更改", "你的 Rent Tracker 账号已改用其他邮箱地址。此通知已发送至原邮箱。", null, "如果不是你本人操作，请立即保护你的邮箱账号。如果你仍处于 Rent Tracker 登录状态，请在设置中更改密码。"],
    ja: ["ログイン用メールアドレスが変更されました", "Rent Tracker のログイン用メールアドレスが変更されたため、変更前のアドレスにお知らせしています。", null, "心当たりがない場合は、すぐにメールアカウントの安全を確保してください。Rent Tracker にログイン中の場合は、設定でパスワードを変更してください。"],
    ko: ["로그인 이메일이 변경되었습니다", "Rent Tracker 계정의 이메일 주소가 변경되어 이전 주소로 이 알림을 보냅니다.", null, "직접 변경하지 않으셨다면 즉시 이메일 계정을 보호하세요. Rent Tracker에 로그인된 상태라면 설정에서 비밀번호를 변경하세요."],
  },
};

function localized({ en, ...translations }) {
  // Go raw string literals keep the HTML attribute and the Go expression independent.
  return Object.entries(translations).map(([code, text], i) =>
    "{{ " + (i ? "else " : "") + "if eq $lang `" + code + "` }}" + text
  ).join("") + "{{ else }}" + en + "{{ end }}";
}

export function authTemplate(copy) {
  const field = index => localized(Object.fromEntries(Object.entries(copy).map(([code, row]) => [code, row[index]])));
  const lang = localized(Object.fromEntries(Object.keys(copy).map(code => [code, code])));
  const html = layout(lang, field(0), field(1), [], copy.en[2] && field(2), "{{ .ConfirmationURL }}", field(3));
  return "{{ $lang := print .Data.language }}\n" + html + "\n";
}

if (import.meta.main) {
  const folder = new URL("./production/supabase/templates/", import.meta.url);
  await mkdir(folder, { recursive: true });
  for (const [name, copy] of Object.entries(emails)) {
    await writeFile(new URL(name + ".html", folder), authTemplate(copy));
  }
}
