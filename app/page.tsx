import { redirect } from "next/navigation";

export default function Home() {
  // 初期表示はロードマップ
  redirect("/roadmap");
}
