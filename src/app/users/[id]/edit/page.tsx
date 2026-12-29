export const dynamic = 'force-dynamic';

import { notFound } from "next/navigation";
import { UserForm } from "@/features/user/components/user-form";
import { getUserById } from "@/features/user/actions/user-actions";

export default async function EditUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getUserById(id);

  if (!user) {
    notFound();
  }

  return (
    <div className="container mx-auto py-10">
      <h1 className="text-3xl font-bold mb-6">ユーザー編集</h1>
      <UserForm user={user} />
    </div>
  );
}
