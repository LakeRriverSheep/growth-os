// 站点底部备案信息：首页和登录页共用
export default function SiteFooter() {
  return (
    <footer className="px-5 pb-5 pt-2 text-center text-[11px] leading-5 text-zinc-600">
      <a
        href="https://beian.miit.gov.cn/"
        target="_blank"
        rel="noopener noreferrer"
        className="transition-colors hover:text-zinc-400"
      >
        湘ICP备2026064534号
      </a>
    </footer>
  );
}
