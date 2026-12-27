import { authPassword } from "@/lib/auth";
import SiteFooter from "../_components/SiteFooter";
import LoginForm from "./LoginForm";

export const metadata = { title: "登录 · I" };

export default function LoginPage() {
  const configured = !!authPassword();
  return (
    <div className="flex min-h-[100dvh] flex-col bg-zinc-950 text-zinc-100">
      <div className="flex flex-1 flex-col items-center justify-center px-6">
        <div className="w-full max-w-xs">
          <h1 className="mb-1 text-center text-[34px] font-bold tracking-[-0.03em]">I</h1>
          <p className="mb-8 text-center text-[15px] text-zinc-500">电子版的自己</p>
          {configured ? (
            <LoginForm />
          ) : (
            <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-3 text-center text-xs leading-5 text-zinc-400">
              还没有设置访问密码：请在微信云托管控制台给服务 i 加环境变量{" "}
              <span className="text-zinc-200">SITE_PASSWORD</span>，重新部署后再来登录。
            </p>
          )}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
