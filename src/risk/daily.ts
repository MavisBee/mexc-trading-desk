export interface DailyState {
    day: string;
    baseline: number;
    locked: boolean;
    netFlows?: number;
}
export function dailyGuard(previous: DailyState | undefined, equity: number, day: string, netExternalFlow = 0): DailyState {
    if (!Number.isFinite(equity) || !Number.isFinite(netExternalFlow))
        throw Error('Invalid equity/flow; entries blocked');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
        throw Error('Invalid risk day');
    if (previous && day < previous.day)
        throw Error('Clock moved backwards; entries blocked');
    const state = !previous || previous.day !== day ? { day, baseline: equity, netFlows:0, locked: equity <= 0 } : { ...previous, netFlows:(previous.netFlows??0)+netExternalFlow };
    if (!Number.isFinite(state.baseline) || state.baseline <= 0)
        return { ...state, locked: true };
    state.locked = state.locked || equity <= 0 || equity-(state.netFlows??0) <= state.baseline * 0.9;
    return state;
}
export function riskDay(now = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
