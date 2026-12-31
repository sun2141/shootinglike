import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export const metadata: Metadata = { title: "개인정보 처리방침 · 킥도사" };

/** 운영자 연락처 — 비어 있으면 문의 줄을 숨긴다. 카카오·네이버·구글 앱 등록 때 이 페이지 주소를 쓴다 */
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";
const UPDATED = "2026년 12월 11일";

export default function PrivacyPage() {
  return (
    <div className="kick-ui mx-auto max-w-xl px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(18px,env(safe-area-inset-top))] text-[15px] leading-relaxed text-gray-200">
      <h1 className="text-2xl font-bold text-white">개인정보 처리방침</h1>
      <p className="mt-1 text-sm text-gray-400">킥도사 Kick Guru · 시행 {UPDATED}</p>

      <Section title="가입은 선택이에요">
        킥도사는 가입하지 않아도 모든 측정을 쓸 수 있어요. 가입(로그인)한 경우에만 아래 정보를 서버에 저장해요.
      </Section>

      <Section title="받는 정보">
        <ul className="list-disc space-y-1 pl-5">
          <li>로그인한 서비스(카카오·네이버·구글)의 회원 번호, 별명, 프로필 사진</li>
          <li>내가 저장한 측정 기록: 공 속도, 거리, 발사 각도, 측정 날짜</li>
          <li>로그인 유지를 위한 접속 정보: IP 주소, 브라우저 종류</li>
        </ul>
        <p className="mt-2">이메일·전화번호·실명은 받지 않아요. 측정 영상은 회원 기록에 저장하지 않아요.</p>
      </Section>

      <Section title="쓰는 곳">로그인 유지와, 폰을 바꿔도 내 기록을 보여 주는 데만 써요. 광고나 다른 목적에는 쓰지 않아요.</Section>

      <Section title="보관 기간">
        탈퇴하면 바로 지워요. &lsquo;내 기록&rsquo; 화면의 &lsquo;탈퇴&rsquo;로 언제든 할 수 있어요. 오래 로그인하지 않으면 로그인 정보는 90일 뒤 끊겨요.
      </Section>

      <Section title="다른 곳에 주는 정보">
        다른 회사에 팔거나 넘기지 않아요. 서비스 운영을 위해 서버(Vercel)와 데이터베이스(Neon)를 빌려 쓰고, 정보는 그 안에 저장돼요.
      </Section>

      {CONTACT && (
        <Section title="문의">
          <a href={`mailto:${CONTACT}`} className="underline">
            {CONTACT}
          </a>
        </Section>
      )}

      <Link href="/me" className="mt-8 inline-flex h-11 items-center gap-1 rounded-full border border-white/15 bg-white/5 pl-2 pr-3.5 text-sm text-gray-200">
        <ChevronLeft size={18} />내 기록
      </Link>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-1.5 text-base font-bold text-white">{title}</h2>
      <div className="break-keep text-gray-300">{children}</div>
    </section>
  );
}
