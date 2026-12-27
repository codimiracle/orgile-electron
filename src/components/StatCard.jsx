import { Card } from './ui/card';
import { cn } from '../lib/utils';

// 首页统计卡片：数字 + 标签，tone 控制强调色（warn/err）
export function StatCard({ num, label, tone }) {
  return (
    <Card className="min-w-[110px] flex-1 px-3 py-2.5 text-center shadow-none">
      <div
        className={cn(
          'text-2xl font-semibold leading-8 tabular-nums',
          tone === 'warn' && 'text-amber-600',
          tone === 'err' && 'text-destructive'
        )}
      >
        {num}
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
    </Card>
  );
}