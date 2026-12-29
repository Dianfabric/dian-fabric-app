"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createCatalogBrowserClient } from "@/lib/supabase-browser";

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createCatalogBrowserClient();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const isFabrics = pathname === "/" || pathname === "/fabrics" || pathname.startsWith("/fabric/");
  const isPhotoSearch = pathname === "/search";
  const isInquiryCart = pathname === "/cart" || pathname === "/inquiry-cart";
  const isAccount = pathname === "/account" || pathname === "/login" || pathname === "/signup" || pathname.startsWith("/profile/");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setIsLoggedIn(!!data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session);
    });
    return () => listener.subscription.unsubscribe();
  }, [supabase.auth]);

  async function signOut() {
    await supabase.auth.signOut();
    setIsLoggedIn(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <header
      className="sticky top-0 z-50 border-b"
      style={{
        background: "rgba(255,255,255,.94)",
        backdropFilter: "blur(8px)",
        borderColor: "var(--line)",
      }}
    >
      <div className="max-w-[1320px] mx-auto h-[64px] sm:h-[70px] px-4 sm:px-8 flex items-center justify-between gap-3">
        <Link
          href="/"
          prefetch={false}
          aria-label="dian"
          className="flex items-center shrink-0"
          onClick={(e) => {
            e.preventDefault();
            try {
              sessionStorage.removeItem("dian-fabrics-state");
              sessionStorage.removeItem("dian-fabrics-scrollY");
            } catch {}
            window.location.href = "/fabrics";
          }}
        >
          <Image
            src="/dian-logo.png"
            alt="DIAN"
            width={140}
            height={43}
            priority
            className="h-[31px] sm:h-[35px] w-auto object-contain"
          />
        </Link>

        <nav className="flex gap-[14px] sm:gap-[26px] whitespace-nowrap text-[13px] sm:text-[14px] tracking-[.02em]" style={{ color: "var(--navy2)" }}>
          <Link
            href="/fabrics"
            prefetch={false}
            className={`py-2 relative hover:text-[var(--navy)] transition-colors ${
              isFabrics ? "font-semibold text-[var(--navy)]" : ""
            }`}
          >
            원단<span className="hidden sm:inline"> 컬렉션</span>
            {isFabrics && (
              <span
                className="absolute left-0 right-0 -bottom-px h-[2px]"
                style={{ background: "var(--navy)" }}
              />
            )}
          </Link>
          <Link
            href="/search"
            prefetch={false}
            className={`py-2 relative hover:text-[var(--navy)] transition-colors ${
              isPhotoSearch ? "font-semibold text-[var(--navy)]" : ""
            }`}
          >
            사진 검색
            {isPhotoSearch && (
              <span
                className="absolute left-0 right-0 -bottom-px h-[2px]"
                style={{ background: "var(--navy)" }}
              />
            )}
          </Link>
          {isLoggedIn ? (
            <Link
              href="/cart"
              prefetch={false}
              className={`py-2 relative hover:text-[var(--navy)] transition-colors ${
                isInquiryCart ? "font-semibold text-[var(--navy)]" : ""
              }`}
            >
              장바구니
              {isInquiryCart && (
                <span
                  className="absolute left-0 right-0 -bottom-px h-[2px]"
                  style={{ background: "var(--navy)" }}
                />
              )}
            </Link>
          ) : null}
          <Link
            href={isLoggedIn ? "/account" : "/login"}
            prefetch={false}
            className={`py-2 relative hover:text-[var(--navy)] transition-colors ${
              isAccount ? "font-semibold text-[var(--navy)]" : ""
            }`}
          >
            {isLoggedIn ? "내 정보" : "로그인"}
            {isAccount && (
              <span
                className="absolute left-0 right-0 -bottom-px h-[2px]"
                style={{ background: "var(--navy)" }}
              />
            )}
          </Link>
          {isLoggedIn ? (
            <button type="button" onClick={signOut} className="hidden sm:block py-2 hover:text-[var(--navy)] transition-colors">
              로그아웃
            </button>
          ) : null}
        </nav>

        <div className="hidden sm:flex gap-5 items-center text-[13px]" style={{ color: "var(--navy2)" }}>
          <a
            href="https://www.diantex.kr/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[var(--navy)] transition-colors"
          >
            diantex.kr
          </a>
        </div>
      </div>
    </header>
  );
}
