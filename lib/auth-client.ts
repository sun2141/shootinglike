"use client";

import { createAuthClient } from "better-auth/react";

/** 브라우저 쪽 로그인 도구 — 같은 주소의 /api/auth 를 쓴다 */
export const authClient = createAuthClient();
