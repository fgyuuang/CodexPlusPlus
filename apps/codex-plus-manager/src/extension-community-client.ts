import { invoke } from "@tauri-apps/api/core";

// 类型只在编译期使用；import type 会被擦除，主界面不会因此静态引入整个社区拓展面板。
export type { Prepared } from "./CommunityExtensionsPanel";

export function request<T>(action: string, payload?: unknown): Promise<T> {
  return invoke<T>("extension_community_request", { action, payload: payload ?? null });
}
