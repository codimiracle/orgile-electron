import { CircleAlert, TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription } from './ui/alert';

// 统一反馈横幅：基于 shadcn Alert（语义色克制，图标着色区分语气）
export function Notice({ tone, children }) {
  return (
    <Alert variant={tone === 'error' ? 'destructive' : 'warning'}>
      {tone === 'error' ? <CircleAlert /> : <TriangleAlert />}
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}