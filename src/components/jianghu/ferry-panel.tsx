import { FERRY_CONTRACTS, ferryContractBlock, type FerryContractId, type FerryState } from './ferry-contracts';

export function FerryPanel({ state, level, result, onStart, onClose }: {
  state: FerryState;
  level: number;
  result: string;
  onStart: (id: FerryContractId) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="ferry-panel-title"
        className="max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="ferry-panel-title" className="font-semibold text-content">照夜渡委托</h2>
          <button type="button" onClick={onClose} className="btn-ghost btn-sm">关闭</button>
        </div>
        <p className="mt-1 text-xs text-muted">首次完成会开启下一项委托，每项每天可领奖一次。失利后可以再战。</p>
        {result && <p role="status" className="mt-3 rounded-lg border border-line bg-surface-raised p-2 text-sm text-content">{result}</p>}
        <ul className="mt-3 space-y-2">
          {FERRY_CONTRACTS.map((contract) => {
            const blocked = ferryContractBlock(state, contract, level);
            const wins = state[contract.id]?.wins ?? 0;
            return (
              <li key={contract.id} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-content">{contract.title}</h3>
                    <p className="text-xs text-muted">Lv.{contract.minLevel} · 已完成 {wins} 次</p>
                  </div>
                  <button type="button" className="btn-primary btn-sm" disabled={blocked !== null} onClick={() => onStart(contract.id)}>
                    {blocked ?? '接下委托'}
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted">{contract.description}</p>
                <p className="mt-1 text-xs text-accent">
                  经验 {contract.reward.exp} · 银两 {contract.reward.silver} · 秘藏碎片 {contract.reward.fragments}
                  {' · '}{contract.reward.items.join('、')}
                  {!wins && contract.firstItem && ' · 首胜另得' + contract.firstItem}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
