import { NotificationPageClient } from '@/features/notification/components/notification-page-client';

export default function NotificationsPage() {
  return (
    <div className="container mx-auto py-8 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">通知</h1>
          <p className="text-gray-600">
            プロジェクト管理に関する重要な通知を確認できます。
          </p>
        </div>

        <NotificationPageClient />
      </div>
    </div>
  );
}
