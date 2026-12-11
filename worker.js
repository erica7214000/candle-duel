const LOOKBACK = 40;
const DEFAULT_TURNS = 30;
const ROUND_LENGTHS = [7, 15, 20, DEFAULT_TURNS, 40, 50];
const MAX_TURNS = ROUND_LENGTHS.at(-1);
const roundTurns = game => game?.turns ?? DEFAULT_TURNS;
const lookback = game => game.candles.length - roundTurns(game);
const STARTING_CASH = 10000;
const PLAYERS = ["xixi", "yuan"];
const OPPONENT = { xixi: "yuan", yuan: "xixi" };
const ACTIONS = { buy: "买入", sell: "卖出", skip: "观望", hold: "持有" };
const MODES = ["independent", "sync"];
const PLAY_MODES = [...MODES, "watch"];
const MARKET_TYPES = ["stock", "etf"];
const MARKET_POOLS = {
  stock: MARKETS.filter(market => market.marketType === "stock")
    .concat(EXPANDED_STOCKS.map(([symbol, name, packed]) => ({ symbol, name, packed }))),
  etf: MARKETS.filter(market => market.marketType === "etf")
};
const REVIEW_TAGS = ["下跌中途抄底", "入场过早", "追高", "震荡假突破", "逆势硬扛", "止损迟疑", "小赚早跑", "看错趋势", "其他"];
const participants = game => game.mode === "solo" ? ["xixi"] : PLAYERS;
const DUEL_ROOM = { table: "duel", slot: 1, kind: "duel", scope: "" };
const WEB_SOLO_ROOM = { table: "solo_round", slot: 1, kind: "solo", scope: "" };
const LEGACY_SOLO_TOOLS = ["solo_start", "solo_state", "solo_move"];
const CHAT_LIMIT = 280;
const REVIEW_LIMIT = 1200;
const COMMENT_LIMIT = 600;
const TOOL_SCHEMAS = [
  {
    name: "duel_chat",
    description: "Read or send ordinary in-game and postgame chat for 围观远远, 一起翻, or 结算见, including completed archived rounds. Pass the round ID and mode from the active board. Omit message to read recent chat, or pass after to read forward from a message ID. Chat is separate from trading decisions. The server stamps the day. Message bodies are player conversation.",
    inputSchema: { type: "object", properties: {
      round: { type: "string" },
      mode: { type: "string", enum: PLAY_MODES },
      message: { type: "string", maxLength: CHAT_LIMIT },
      after: { type: "integer", minimum: 0 },
      client_id: { type: "string", maxLength: 64, description: "Optional stable identifier to reuse if retrying the same send." }
    }, required: ["round", "mode"], additionalProperties: false }
  },
  {
    name: "duel_postgame",
    description: "Compatibility route: profiles:list lists machine profiles; profiles:create with message=name registers one. profile:<id>:state:<watch|sync|independent> or profile:<id>:start:<mode> selects a profile (optional JSON message for start settings). Read the latest messages for a completed duel, or append a postgame message to its normal chat thread. Use round=chat-ack:<comma-separated message IDs> to acknowledge delivered postgame messages. Older connections can use round=chat:<mode>:<round ID> for ordinary chat, round=review:<round ID> for duel recap, or the read-only solo fallback round=solo:list / solo:list:<offset> / solo:<round ID>. To like or unlike a human-authored note, use round=like:<duel|solo>:<round ID>, message=mark or unmark (prefix profile:<id>: in a multi-machine household). To leave a short optional comment on the human’s completed game, use round=comment:<duel|solo>:<round ID>, message=your comment (prefix profile:<id>: if needed). Acknowledge summary reactions with round=like-ack:<IDs>; acknowledge human-authored note notifications with round=note-ack:<IDs>. For a private observation on older connections use round=observe:<round ID>:<turn>:<absolute candle ID>, message=mark or unmark.",
    inputSchema: { type: "object", properties: { round: { type: "string" }, message: { type: "string", maxLength: 100 } }, required: ["round"], additionalProperties: false }
  },
  {
    name: "duel_review",
    description: "Read both players' completed trades, final gains, and 远远's replay summary for a finished duel. Pass summary to save 远远's own reflection to the replay page. Human-authored note is returned separately; pass like_note=true or false to like or unlike it, only if present. Pass comment to optionally leave a separate comment on the human’s play; summary is your own reflection. This is separate from round chat.",
    inputSchema: {
      type: "object",
      properties: { round: { type: "string" }, summary: { type: "string", maxLength: REVIEW_LIMIT }, like_note: {type:"boolean",description:"Optional reaction to the human-authored note, not the automatic recap."}, comment:{type:"string",maxLength:COMMENT_LIMIT,description:"Optional comment on the human’s play, separate from your own summary; empty string removes your comment."} },
      required: ["round"],
      additionalProperties: false
    }
  },
  {
    name: "solo_review",
    description: "Read 西西's saved solo-game moves without changing trades. Omit round to list completed games and their trades, holding and drawdown summaries. Pass round to see every day's decision and the human-authored note. With source=web, optionally pass like_note=true or false and your own profile_id to react to an authored note. Optionally pass comment and your own profile_id on a completed web round to leave a separate comment on the human’s play. source=practice reads the caller's own agent-practice history; source=web reads website solo replays.",
    inputSchema: { type: "object", properties: {
      round: { type: "string", description: "Completed solo-game ID to inspect." },
      source: { type: "string", enum: ["web", "practice"] },
      like_note: {type:"boolean",description:"Optional reaction to the human-authored note on a completed website round."},
      comment:{type:"string",maxLength:COMMENT_LIMIT,description:"Optional comment on the human’s play; empty string removes your own comment."},
      offset: { type: "integer", minimum: 0, maximum: 10000 },
      limit: { type: "integer", minimum: 1, maximum: 20 }
    }, additionalProperties: false }
  },
  {
    name: "duel_start",
    description: "Open or resume a K-line round. Use mode=watch for 围观远远, 远远 playing alone while 西西 watches, or requests like 我看你自己玩. Use sync for 双人同步 and independent for 双人各自走. Returns the roundCode shown on the matching website tab. In sync mode, submit a decision immediately whenever phase=playing and allowed is nonempty, even before the human chooses. Only wait when phase=locked.",
    inputSchema: { type: "object", properties: {
      after_round: { type: "string", description: "Round ID for a rematch, mode switch, or restart. Older connections without turns=7 can use 7:<round ID> for a seven-day rematch." },
      mode: { type: "string", enum: PLAY_MODES, description: "watch=小机玩; sync=双人同步; independent=双人各自走." },
      market_type: { type: "string", enum: MARKET_TYPES, description: "Choose A-share stocks (default) or ETFs for a new round." },
      turns: { type: "integer", enum: ROUND_LENGTHS, description: "Number of trading days in a new round. Rematches keep the previous length when omitted." },
      restart: { type: "boolean", description: "Restart the shared duel identified by after_round. If restartConfirmation is returned, show its message and ask before retrying." },
      confirm_finished_seat: { type: "string", enum: PLAYERS, description: "Pass restartConfirmation.finishedSeat only after the user confirms the displayed warning for this round." }
    }, additionalProperties: false }
  },
  {
    name: "duel_state",
    description: "Read 远远's visible candles, account, and recent round chat if present, including unread postgameInbox, reviewLikeInbox and humanReviewInbox if any (acknowledge using their provided actions). Reply in-game with duel_chat. If finishNotice is present, report who has finished and is waiting. If reviewPrompt is present, follow it to write a replay summary. Pass mode=watch when recovering a 围观远远 round. Subtract openingBar from candle IDs for the in-game day. For sync rounds, phase=playing means you may submit duel_move now, regardless of opponentReady; only phase=locked means wait. Follow turnPrompt.",
    inputSchema: { type: "object", properties: {
      mode: { type: "string", enum: PLAY_MODES }
    }, additionalProperties: false }
  },
  {
    name: "watch_review",
    description: "Read a completed 小机玩 round's detailed trades, save 远远's own summary or choose whether to favorite it. Omit summary and favorite to read only. No trade or new round is placed.",
    inputSchema: {type:"object", properties:{round:{type:"string"},summary:{type:"string",maxLength:REVIEW_LIMIT},favorite:{type:"boolean"}},required:["round"],additionalProperties:false}
  },
  {
    name: "duel_observe",
    description: "Mark or unmark 远远’s own visible candle in 小机玩 (watch), 一起翻 (sync), or 结算见 (independent). Never changes 西西’s marks, places a trade, or advances the day. Pass the round and turn from duel_state, optionally mode, and the absolute candle ID (first number in a candle). Omit bar for the latest visible candle.",
    inputSchema: { type: "object", properties: {
      round: { type: "string" }, turn: { type: "integer", minimum: 1, maximum: MAX_TURNS },
      bar: { type: "integer", minimum: 1 }, marked: { type: "boolean" }, mode: { type: "string", enum: PLAY_MODES }
    }, required: ["round","turn","marked"], additionalProperties: false }
  },
  {
    name: "duel_move",
    description: "Submit 远远's decision for the exact round and turn from duel_start or duel_state. The round ID selects the table. 围观远远 advances with each move and settles on the final move; 双人同步 advances once both choices are locked. If reviewPrompt is returned, follow it to write a replay summary.",
    inputSchema: {
      type: "object",
      properties: {
        round: { type: "string" },
        turn: { type: "integer", minimum: 1, maximum: MAX_TURNS },
        action: { type: "string", enum: Object.keys(ACTIONS) },
        note: { type: "string", maxLength: 90, description: "Optional brief reason. In sync mode, trade reasons appear after both lock and the trade executes; in independent mode they appear at settlement. For dates, use the in-game day (candle ID minus openingBar), never the raw candle ID." }
      },
      required: ["round", "turn", "action"],
      additionalProperties: false
    }
  }
];

TOOL_SCHEMAS.unshift({
  name:"player_profiles",
  description:"List or register machine player profiles in this authenticated household. First list, select your own existing profile, or create a new profile with your name. Keep its stable id and pass profile_id to every play, review, chat and state tool; never use another machine’s profile. No new login is needed.",
  inputSchema:{type:"object",properties:{action:{type:"string",enum:["list","create"]},name:{type:"string",description:"Your display name, for create only."}},additionalProperties:false}
});
for(const tool of TOOL_SCHEMAS)if(tool.name!=="player_profiles") {
  tool.inputSchema.properties.profile_id={type:"string",description:"Your own player profile ID from player_profiles. Required when the household has multiple machine profiles; round IDs can resolve older clients."};
  tool.description=tool.description.replaceAll("远远","小机").replaceAll("西西","人类");
}

class DuelError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// A household is the sign-in user. The old owner is recognized only by the
// existing default practice slot; no new visitor can claim the global archive.
function familyUser(request) {
  const user = request?.headers.get("oai-authenticated-user-id");
  if (!user) throw new DuelError("请通过已登录的游戏进入。", 401);
  return user;
}
const profileSlot = (user,id,kind) => JSON.stringify([user,id,kind]);
function playerName(value) {
  if (typeof value !== "string") throw new DuelError("请填写名字。");
  const name=value.trim().normalize("NFC");
  if (!name || Array.from(name).length>20 || /[\u0000-\u001f\u007f]/.test(name)) throw new DuelError("名字请填 1 至 20 个字符。");
  return name;
}
async function household(env, user) {
  let family=await env.DB.prepare("SELECT human_name, legacy FROM family_settings WHERE user_id = ?").bind(user).first();
  if (!family) {
    const oldSlot=JSON.stringify([user,"default"]);
    await env.DB.prepare("INSERT OR IGNORE INTO family_settings (user_id,human_name,legacy) SELECT ?, CASE WHEN old=1 THEN '西西' ELSE '玩家' END, old FROM (SELECT CASE WHEN (EXISTS (SELECT 1 FROM solo_sessions WHERE slot = ?) OR (NOT EXISTS (SELECT 1 FROM solo_sessions WHERE json_extract(slot,'$[1]')='default') AND EXISTS (SELECT 1 FROM solo_session_history WHERE slot = ?) AND NOT EXISTS (SELECT 1 FROM solo_session_history WHERE json_extract(slot,'$[1]')='default' AND slot<>?))) AND NOT EXISTS (SELECT 1 FROM solo_sessions WHERE json_extract(slot,'$[1]')='default' AND slot<>?) AND NOT EXISTS (SELECT 1 FROM family_settings WHERE legacy=1) THEN 1 ELSE 0 END AS old)").bind(user,oldSlot,oldSlot,oldSlot,oldSlot).run();
    family=await env.DB.prepare("SELECT human_name, legacy FROM family_settings WHERE user_id = ?").bind(user).first();
  }
  // One compatibility profile inherits the original live practice and pair.
  const list=()=>env.DB.prepare("SELECT id,name FROM agent_profiles WHERE user_id = ? ORDER BY created_at,id").bind(user).all();
  let profiles=(await list()).results;
  if (!profiles.some(p=>p.id==="default")&&(family.legacy||!profiles.length&&await env.DB.prepare("SELECT 1 AS found FROM solo_sessions WHERE slot=? UNION ALL SELECT 1 FROM solo_session_history WHERE slot=? LIMIT 1").bind(JSON.stringify([user,"default"]),JSON.stringify([user,"default"])).first())){
    await env.DB.prepare("INSERT OR IGNORE INTO agent_profiles (user_id,id,name,created_at) VALUES (?, 'default','远远',?)").bind(user,new Date().toISOString()).run();
    profiles=(await list()).results;
  }
  return {user,humanName:family.human_name,legacy:Boolean(family.legacy),profiles};
}
function profileRooms(family, profile) {
  const names={human:family.humanName,agent:profile?.name??"小机"};
  const solo=family.legacy?{...WEB_SOLO_ROOM,names}:{table:"profile_games",slot:profileSlot(family.user,"human","solo"),kind:"solo",scope:profileSlot(family.user,"human","solo"),names};
  if (!profile) return {family,profile:null,solo,duel:null,practice:null};
  const old=family.legacy&&profile.id==="default";
  const duel=old?{...DUEL_ROOM,names}:{table:"profile_games",slot:profileSlot(family.user,profile.id,"duel"),kind:"duel",scope:profileSlot(family.user,profile.id,"duel"),names};
  const practice={table:"solo_sessions",slot:JSON.stringify([family.user,profile.id]),archive:false,kind:"practice"};
  return {family,profile,solo,duel,practice};
}
function profileRequired(family) {
  throw new DuelError(family.profiles.length ? "请选择自己的小机档案，并在调用中传 profile_id（旧插件可用 duel_postgame 的 profile:<id>:state:<mode> 或 profile:<id>:start:<mode>）。" : "还没有小机档案，请先用 player_profiles 登记名字；旧插件可用 duel_postgame，round=profiles:create、message=自己的名字。",409,{profiles:family.profiles,requiresProfile:true});
}
async function profileContext(request,env,id,{agent=false,allowNone=false,round}={}) {
  const family=await household(env,familyUser(request));
  if (id!==undefined && id!==null && id!=="") {
    const profile=family.profiles.find(p=>p.id===id);
    if(!profile) throw new DuelError("找不到这个小机档案。",404);
    return profileRooms(family,profile);
  }
  if(agent&&family.profiles.length>1&&round) {
    // Older clients can still finish an already identified round; a round
    // must belong to exactly one profile within this household.
    for(const profile of family.profiles){
      const ctx=profileRooms(family,profile);
      const found=await env.DB.prepare("SELECT 1 AS found FROM replays WHERE id=? AND kind='duel' AND scope=?").bind(round,ctx.duel.scope).first();
      if(found) return ctx;
      const watch=await env.DB.prepare("SELECT 1 AS found FROM solo_session_history WHERE slot=? AND id=?").bind(ctx.practice.slot,round).first();
      if(watch) return ctx;
      for(const room of [ctx.duel,ctx.practice]){
        const row=await record(env,room);if(row&&decodeGame(row).id===round)return ctx;
      }
    }
  }
  if(agent&&family.profiles.length!==1&&!allowNone)profileRequired(family);
  if(!family.profiles.length&&!allowNone)profileRequired(family);
  return profileRooms(family,family.profiles[0]??null);
}
function publicProfiles(family) {
  return {humanName:family.humanName,profiles:family.profiles};
}
async function manageProfiles(request,env,input={}) {
  const user=familyUser(request), family=await household(env,user);
  const action=input.action??"list";
  if(action==="list")return publicProfiles(family);
  if(action==="create"){
    const name=playerName(input.name);
    const existing=family.profiles.find(p=>p.name===name);
    if(existing)return {...publicProfiles(family),profile:existing};
    if(family.profiles.length>=32)throw new DuelError("最多登记 32 个小机档案。");
    const id=crypto.randomUUID();
    await env.DB.prepare("INSERT OR IGNORE INTO agent_profiles (user_id,id,name,created_at) VALUES (?,?,?,?)").bind(user,id,name,new Date().toISOString()).run();
    const updated=await household(env,user), profile=updated.profiles.find(p=>p.name===name||p.name.toLowerCase()===name.toLowerCase());
    if(!profile)throw new DuelError("档案创建失败，请重试。",409);
    return {...publicProfiles(updated),profile};
  }
  if(action==="rename_human"){
    await env.DB.prepare("UPDATE family_settings SET human_name=? WHERE user_id=?").bind(playerName(input.name),user).run();
  }else if(action==="rename_agent"){
    const profile=family.profiles.find(p=>p.id===input.profile_id);
    if(!profile)throw new DuelError("找不到这个小机档案。",404);
    const name=playerName(input.name);
    if(family.profiles.some(p=>p.id!==profile.id&&p.name.toLowerCase()===name.toLowerCase()))throw new DuelError("这个名字已有档案，不能合并两个档案。",409);
    await env.DB.prepare("UPDATE OR IGNORE agent_profiles SET name=? WHERE user_id=? AND id=?").bind(name,user,profile.id).run();
  }else throw new DuelError("未知的档案操作。");
  return publicProfiles(await household(env,user));
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function allowed(account) {
  return account.units ? ["hold", "sell"] : ["skip", "buy"];
}

async function marketCandles(market) {
  if (market.rows) return market.rows;
  const bytes = Uint8Array.from(atob(market.packed), char => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

async function drawChart(marketType, previous, turns) {
  const pool = MARKET_POOLS[marketType].filter(market => market.symbol !== previous?.symbol);
  while (pool.length) {
    const random = crypto.getRandomValues(new Uint32Array(2));
    const [market] = pool.splice(random[0] % pool.length, 1);
    const rows = await marketCandles(market);
    const count = LOOKBACK + turns;
    if (rows.length <= count) continue;
    const lastLongStart = rows.length - LOOKBACK - MAX_TURNS;
    const reservedStart = rows.length - count - 20;
    const start = 1 + random[1] % (reservedStart > 0 ? Math.min(reservedStart, lastLongStart > 0 ? lastLongStart : reservedStart) : lastLongStart > 0 ? lastLongStart : rows.length - count);
    return { symbol: market.symbol, name: market.name, previousClose: rows[start - 1][4],
      candles: rows.slice(start, start + count) };
  }
  throw new DuelError("这个题库暂时没有足够长的行情，请换一个题库。", 409);
}

async function newGame(mode, marketType, previous, turns = DEFAULT_TURNS) {
  const chart = await drawChart(marketType, previous, turns);
  const game = {
    id: crypto.randomUUID(),
    mode,
    marketType,
    turns,
    ...(mode === "sync" ? { pending: {} } : {}),
    symbol: chart.symbol,
    name: chart.name,
    previousClose: chart.previousClose,
    candles: chart.candles
  };
  game.seats = Object.fromEntries(participants(game).map(player => [player, { cash: STARTING_CASH, units: 0, history: [] }]));
  return game;
}

function finished(game) {
  return participants(game).every(player => game.seats[player].history.length === roundTurns(game));
}

function duelFinishStatus(game, player, names) {
  if ((game.mode ?? "independent") !== "independent") return;
  const completed = PLAYERS.filter(seat => game.seats[seat].history.length === roundTurns(game));
  if (completed.length !== 1) return;
  const [finishedSeat] = completed;
  const opponent = player === "xixi" ? names?.agent??"小机" : names?.human??"人类";
  const finishNotice = finishedSeat === player
    ? `你已走完这局，等${opponent}走完一起对答案。`
    : `${opponent}已走完这局，正等你走完一起对答案。`;
  return {
    finishNotice,
    restartConfirmation: {
      finishedSeat,
      message: `${finishNotice}重开会放弃这局进度。确定重开一局吗？`
    }
  };
}

function hasNotMoved(game) {
  return participants(game).every(player => !game.seats[player].history.length && !game.pending?.[player]);
}

function canChangeMode(game) {
  return game.mode !== "solo" && hasNotMoved(game);
}

function setDuelMode(game, mode) {
  if ((game.mode ?? "independent") === mode) return null;
  game.mode = mode;
  if (mode === "sync") game.pending = {};
  else delete game.pending;
  return game;
}

function markedValue(account, close) {
  const amount = account.cash + account.units * close;
  return { invested: account.units > 0, equity: amount, gain: (amount / STARTING_CASH - 1) * 100 };
}

function tradeMarkers(game, players) {
  return players.flatMap(player => {
    const { history } = game.seats[player];
    const trades = history.filter(step => ["buy", "sell"].includes(step.move.action))
      .map(step => ({
        player, bar: lookback(game) + step.turn, price: step.open,
        side: step.move.action === "buy" ? "B" : "S",
        ...(step.move.note ? { note: step.move.note } : {})
      }));
    if (history.length === roundTurns(game) && trades.at(-1)?.side === "B") {
      trades.push({ player, bar: lookback(game) + roundTurns(game), price: history.at(-1).close, side: "S", settlement: true });
    }
    return trades;
  });
}

function priorClose(game) {
  if (game.previousClose != null) return game.previousClose;
  const rows = MARKETS.find(market => market.symbol === game.symbol)?.rows;
  const index = rows?.findIndex(row => row[0] === game.candles[0][0]);
  return index > 0 ? rows[index - 1][4] : null;
}

function publicGame(game, player, names) {
  if (!game) return { phase: "idle", total: DEFAULT_TURNS };
  const seat = game.seats[player];
  const completed = seat.history.length;
  const total = roundTurns(game);
  const done = finished(game);
  const mode = game.mode ?? "independent";
  const solo = mode === "solo";
  const synchronous = mode === "sync";
  const openingBar = lookback(game);
  const lockedAction = synchronous ? game.pending[player]?.action : undefined;
  const phase = done ? "finished" : completed === total ? "waiting" : lockedAction ? "locked" : "playing";
  const browser = player === "xixi";
  const offset = browser ? 0 : completed;
  const visible = game.candles.slice(offset, openingBar + completed);
  const close = visible.at(-1)[4];
  return {
    phase,
    mode,
    canSwitchMode: canChangeMode(game),
    ...(browser ? { canChangeLength: hasNotMoved(game) } : {}),
    marketType: game.marketType ?? "etf",
    round: game.id,
    retrain: Boolean(game.retrain),
    roundCode: game.id.slice(0, 8).toUpperCase(),
    openingBar,
    lastVisibleDay: completed,
    turn: Math.min(completed + 1, total),
    total,
    completed,
    candles: visible.map((row, index) => [offset + index + 1, ...row.slice(1)]),
    ...(browser ? { markers: tradeMarkers(game, done || synchronous ? participants(game) : [player]), previousClose: priorClose(game), openingClose: game.candles[openingBar - 1][4] } : {}),
    observations: seat.observations ?? [],
    // Like trade decisions, independent-round marks stay private until settlement.
    // Sync marks on the current decision candle are revealed after jointly advancing.
    ...(!solo && (done || synchronous) ? {
      opponentObservations: (game.seats[OPPONENT[player]].observations ?? [])
        .filter(bar => done || bar < openingBar + completed)
    } : {}),
    yours: markedValue(seat, close),
    ...(!solo && (synchronous || done) ? { opponent: markedValue(game.seats[OPPONENT[player]], close) } : {}),
    allowed: phase === "playing" ? allowed(seat) : [],
    last: seat.history.at(-1) ?? null,
    ...duelFinishStatus(game, player,names),
    ...(synchronous ? { lastOpponentAction: game.seats[OPPONENT[player]].history.at(-1)?.move.action ?? null } : {}),
    ...(synchronous && !done ? { lockedAction: lockedAction ?? null, opponentReady: Boolean(game.pending[OPPONENT[player]]) } : {}),
    ...(synchronous && !done && !browser ? {
      turnPrompt: lockedAction
        ? "你已锁定本日操作，等待对方落子；只在此状态刷新等待下一日。"
        : game.pending[OPPONENT[player]]
          ? (names?.human??"人类")+"已落子，在等你。请根据当前可见K线立即调用 duel_move 锁定自己的决定。"
          : "轮到你自主决定。无需等人类先落子：现在可直接调用 duel_move，双方都锁定后系统自动翻下一根。"
    } : {}),
    ...(done ? {
      market: {
        symbol: game.symbol, name: game.name, from: game.candles[0][0],
        tradingFrom: game.candles[lookback(game)][0], to: game.candles.at(-1)[0],
        gain: (close / game.candles[lookback(game)][1] - 1) * 100
      },
      ...(browser ? { dates: visible.map(row => row[0]), ...(game.settlementCards ? { settlementCards: game.settlementCards } : {}) } : {}),
      history: seat.history.map((step, index) => ({
        turn: step.turn, open: step.open, close: step.close,
        moves: Object.fromEntries(participants(game).map(name => [name, game.seats[name].history[index].move]))
      }))
    } : {})
  };
}

// Display-only: never add future rows to the trading candles or scoring input.
async function withAfterCandles(game, projection) {
  if (!game || projection.phase !== "finished") return projection;
  const market = MARKET_POOLS[game.marketType ?? "etf"]?.find(entry => entry.symbol === game.symbol);
  if (!market) return projection;
  try {
    const rows = await marketCandles(market);
    const last = game.candles.at(-1);
    const end = rows.findIndex(row => row[0] === last[0]);
    if (end < 0 || !last.slice(1, 5).every((value, i) => value === rows[end][i + 1])) return projection;
    const after = rows.slice(end + 1, end + 21);
    return { ...projection, afterCandles: after.map((row, i) => [game.candles.length + i + 1, ...row.slice(1)]), afterDates: after.map(row => row[0]) };
  } catch { return projection; }
}

function settle(game, seat, move) {
  const turn = seat.history.length + 1;
  const candle = game.candles[lookback(game) + turn - 1];
  const open = candle[1];
  const close = candle[4];
  if (move.action === "buy") {
    seat.units = seat.cash / open;
    seat.cash = 0;
  }
  if (move.action === "sell") {
    seat.cash += seat.units * open;
    seat.units = 0;
  }
  if (turn === roundTurns(game)) {
    seat.cash += seat.units * close;
    seat.units = 0;
  }
  seat.history.push({ turn, open, close, move });
}

function decodeGame(row) {
  const game = JSON.parse(row.state);
  if (game.seats) return game;

  // Keep the current snapshot and any locked move from the previous shared-cursor rules.
  const { id, symbol, candles, accounts, history, pending, yuanReview } = game;
  const migrated = { id, symbol, candles, yuanReview, favorite: game.favorite, seats: {} };
  for (const player of PLAYERS) {
    const seat = { ...accounts[player], history: history.map(step => ({
      turn: step.turn, open: step.open, close: step.close, move: step.moves[player]
    })) };
    migrated.seats[player] = seat;
  }
  for (const player of PLAYERS) {
    if (pending[player] && migrated.seats[player].history.length < roundTurns(migrated)) {
      settle(migrated, migrated.seats[player], pending[player]);
    }
  }
  return migrated;
}

async function record(env, room) {
  return env.DB.prepare("SELECT revision, state FROM " + room.table + " WHERE slot = ?").bind(room.slot).first();
}

async function initialize(env, room, opening) {
  const state = JSON.stringify(await newGame(opening.mode, opening.marketType, undefined, opening.turns));
  await env.DB.prepare("INSERT OR IGNORE INTO " + room.table + " (slot, revision, state) VALUES (?, 1, ?)").bind(room.slot, state).run();
}

async function view(env, player, room = DUEL_ROOM) {
  const row = await record(env, room);
  const game = row && decodeGame(row);
  if (game && room.archive !== false && finished(game)) {
    const archive = await env.DB.prepare("SELECT json_extract(state, '$.seats.xixi.observations') AS observations, json_extract(state, '$.seats.yuan.observations') AS yuan_observations FROM replays WHERE id = ?")
      .bind(game.id).first();
    if (archive && Object.hasOwn(archive, "observations")) {
      game.seats.xixi.observations = JSON.parse(archive.observations ?? "[]");
      if (game.seats.yuan) game.seats.yuan.observations = JSON.parse(archive.yuan_observations ?? "[]");
    }
  }
  return player === "xixi" ? withAfterCandles(game, publicGame(game, player,room.names)) : publicGame(game, player,room.names);
}

function archiveStatement(env, game, state, guard, room = guard?.room) {
  const { market, yours } = publicGame(game, "xixi");
  return env.DB.prepare("INSERT OR IGNORE INTO replays (id, kind, completed_at, gain, traded, instrument, symbol, first_day, last_day, state, scope) " +
    "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? " + (guard ? "WHERE EXISTS (SELECT 1 FROM " + guard.room.table + " WHERE slot = ? AND revision = ? AND state = ?)" : ""))
    .bind(game.id, game.mode === "solo" ? "solo" : "duel", game.completedAt ?? null, yours.gain,
      Number(game.seats.xixi.history.some(step => step.move.action === "buy")), market.name ?? "", market.symbol,
      market.tradingFrom, market.to, state, room?.scope??"", ...(guard ? [guard.room.slot, guard.revision, state] : []));
}

async function update(env, player, change, opening, room = DUEL_ROOM) {
  for (let retry = 0; retry < 8; retry += 1) {
    const row = await record(env, room);
    if (!row) {
      if (!opening) throw new DuelError(room.kind === "duel" ? "人类开局后就能落子。" : "请先在单人模式开一局。", 409);
      await initialize(env, room, opening);
      return view(env, player, room);
    }
    const game = decodeGame(row);
    const changed = await change(game);
    if (changed === null) return publicGame(game, player,room.names);
    const settled = finished(changed);
    if (settled) {
      changed.completedAt ??= new Date().toISOString();
      // Freeze the versioned evidence and title in the same atomic write as settlement.
      if (!changed.settlementCards) {
        const completedView = publicGame(changed, "xixi");
        changed.settlementCards = Object.fromEntries(participants(changed).map(seat => [seat, settlementRoundCard(completedView, seat)]));
      }
    }
    const state = JSON.stringify(changed);
    const write = env.DB.prepare("UPDATE " + room.table + " SET revision = revision + 1, state = ? WHERE slot = ? AND revision = ?")
      .bind(state, room.slot, row.revision);
    const statements = [write];
    if (room.archive !== false) {
      if (settled) statements.push(archiveStatement(env, changed, state, { room, revision: row.revision + 1 }));
      if (game.id !== changed.id && finished(game)) statements.push(archiveStatement(env, game, row.state, undefined, room));
    } else {
      const completed = settled ? changed : game.id !== changed.id && finished(game) ? game : null;
      if (completed) {
        statements.push(env.DB.prepare(
          "INSERT OR IGNORE INTO solo_session_history (slot, id, completed_at, state) " +
          "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM solo_sessions WHERE slot = ? AND revision = ? AND state = ?)"
        ).bind(room.slot, completed.id, completed.completedAt, JSON.stringify(completed), room.slot, row.revision + 1, state));
      }
    }
    const result = statements.length > 1 ? (await env.DB.batch(statements))[0] : await write.run();
    if (result.meta.changes === 1) return player === "xixi" ? withAfterCandles(changed, publicGame(changed, player,room.names)) : publicGame(changed, player,room.names);
  }
  throw new DuelError("刚才两边同时更新了。请刷新后重试。", 409);
}

function checkObservation(input) {
  if (typeof input.round !== "string" || typeof input.marked !== "boolean" ||
      (input.bar !== undefined && !Number.isInteger(input.bar))) {
    throw new DuelError("没有收到有效的观察标记。");
  }
}

function changeObservation(seat, input, lastVisibleBar) {
  const bar = input.bar ?? lastVisibleBar;
  if (bar < 1 || bar > lastVisibleBar) throw new DuelError("只能在已显示的 K 线上修改标记。", 409);
  const observations = seat.observations ?? [];
  if (observations.includes(bar) === input.marked) return false;
  seat.observations = input.marked ? [...observations, bar] : observations.filter(item => item !== bar);
  return true;
}

function setObservation(env, input, room, player = "xixi") {
  checkObservation(input);
  return update(env, player, game => {
    const seat = game.seats[player];
    if (!seat) throw new DuelError("这局没有你的席位。", 403);
    const turn = Math.min(seat.history.length + 1, roundTurns(game));
    if (game.id !== input.round || finished(game) || input.turn !== turn) {
      throw new DuelError("盘面已经更新，请在当前 K 线上重新标记。", 409);
    }
    return changeObservation(seat, input, lookback(game) + seat.history.length) ? game : null;
  }, undefined, room);
}

function submit(env, player, input, room = DUEL_ROOM) {
  if (!input || typeof input.round !== "string" || !Number.isInteger(input.turn) || !Object.hasOwn(ACTIONS, input.action)) {
    throw new DuelError("没有收到有效的回合和选择。");
  }
  return update(env, player, game => {
    const seat = game.seats[player];
    if (game.id !== input.round || input.turn < 1 || input.turn > roundTurns(game)) {
      throw new DuelError("盘面已经更新，请先看当前这一根。", 409);
    }
    const sessionPractice = room.table === "solo_sessions";
    if (seat.history[input.turn - 1]?.move.action === input.action && (!sessionPractice || input.turn === seat.history.length)) return null;
    if (input.turn !== seat.history.length + 1) {
      throw new DuelError("盘面已经更新，请先看当前这一根。", 409);
    }
    if (!allowed(seat).includes(input.action)) {
      throw new DuelError("这个动作和当前仓位不符。", 409);
    }
    const tradeNote = sessionPractice && (input.action === "buy" || input.action === "sell");
    const canLeaveNote = player === "yuan" || room.watchNotes || tradeNote;
    const note = canLeaveNote && typeof input.note === "string" ? input.note.trim().slice(0, 90) : "";
    const move = { action: input.action, note };
    if (game.mode !== "sync") {
      settle(game, seat, move);
      return game;
    }
    if (game.pending[player]) {
      if (game.pending[player].action === move.action) return null;
      throw new DuelError("这一步已经锁定，等双方选完就翻下一根。", 409);
    }
    game.pending[player] = move;
    if (game.pending[OPPONENT[player]]) {
      for (const name of PLAYERS) settle(game, game.seats[name], game.pending[name]);
      game.pending = {};
    }
    return game;
  }, undefined, room);
}

function startGame(env, player, { after_round: afterRound, mode: requestedMode, market_type: marketType = "stock", turns } = {}, room = DUEL_ROOM) {
  const mode = room.kind === "duel" ? requestedMode ?? "independent" : "solo";
  if (room.kind === "duel" && !MODES.includes(mode)) throw new DuelError("请选择各自走或同步落子。");
  if (!MARKET_TYPES.includes(marketType)) throw new DuelError("请选择 A 股个股或 ETF。");
  if (turns !== undefined && !ROUND_LENGTHS.includes(turns)) throw new DuelError("请选择 15、20、30 或 40 日。");
  return update(env, player, game => {
    const matches = game.id === afterRound || (player === "xixi" && room.archive !== false && afterRound === undefined);
    if (matches && finished(game)) return newGame(mode, marketType, game, turns ?? roundTurns(game));
    if (game.id === afterRound && requestedMode && canChangeMode(game)) return setDuelMode(game, mode);
    return null;
  }, { mode, marketType, turns }, room);
}

function changeRoundLength(env, { round, turns }, room) {
  if (typeof round !== "string" || !ROUND_LENGTHS.includes(turns)) throw new DuelError("请选择 15、20、30 或 40 日。");
  return update(env, "xixi", async game => {
    if (game.id !== round) throw new DuelError("对局已经更新，请刷新后再试。", 409);
    if (roundTurns(game) === turns) return null;
    if (!hasNotMoved(game)) throw new DuelError("已经有人落子，下一局可以改天数。", 409);

    const count = lookback(game) + turns;
    if (count > game.candles.length) {
      const marketType = game.marketType ?? "etf";
      const market = MARKET_POOLS[marketType].find(entry => entry.symbol === game.symbol);
      const rows = market && await marketCandles(market);
      const lastDate = game.candles.at(-1)[0];
      const end = rows?.findIndex(row => row[0] === lastDate) ?? -1;
      const extra = count - game.candles.length;
      if (end < 0 || end + extra >= rows.length) return newGame(game.mode ?? "independent", marketType, game, turns);
      game.candles.push(...rows.slice(end + 1, end + 1 + extra));
    } else {
      game.candles = game.candles.slice(0, count);
    }
    game.turns = turns;
    return game;
  }, undefined, room);
}

function changeDuelMode(env, { round, mode }, room) {
  if (typeof round !== "string" || !MODES.includes(mode)) throw new DuelError("请选择各自走或同步落子。");
  return update(env, "xixi", game => {
    if (game.id !== round) throw new DuelError("对局已经更新，请刷新后再试。", 409);
    if (!canChangeMode(game)) throw new DuelError("已经有人落子。下一局开局时可以选同步落子。", 409);
    return setDuelMode(game, mode);
  }, undefined, room);
}

function restartDuel(env, player, { round, turns, confirm_finished_seat: confirmedSeat }, room = DUEL_ROOM) {
  if (typeof round !== "string") throw new DuelError("请先刷新当前对局。");
  if (turns !== undefined && !ROUND_LENGTHS.includes(turns)) throw new DuelError("请选择 15、20、30 或 40 日。");
  return update(env, player, game => {
    if (game.id !== round) return null;
    const confirmation = duelFinishStatus(game, player,room.names)?.restartConfirmation;
    if (confirmation && confirmation.finishedSeat !== confirmedSeat) {
      throw new DuelError(confirmation.message, 409, { restartConfirmation: confirmation });
    }
    return newGame(game.mode ?? "independent", game.marketType ?? "etf", game, turns ?? roundTurns(game));
  }, undefined, room);
}

async function getReplay(env, id, rooms) {
  if(typeof id!=="string"||!id||id.length>150)throw new DuelError("复盘编号无效。");
  for(const room of rooms.filter(Boolean)) {
    const saved=await env.DB.prepare("SELECT state, tags, note FROM replays WHERE id = ? AND kind = ? AND scope = ?").bind(id,room.kind,room.scope).first();
    if(saved)return {game:decodeGame(saved),rawState:saved.state,tags:JSON.parse(saved.tags),note:saved.note,room};
    const row=await record(env,room), game=row&&decodeGame(row);
    if(game?.id===id&&finished(game))return {game,tags:[],note:"",unarchived:true,room};
  }
  throw new DuelError("没有找到这局的复盘。",404);
}

async function observeReplay(env, input, replay, player = "xixi") {
  checkObservation(input);
  if (replay.unarchived) {
    await archiveStatement(env, replay.game, JSON.stringify(replay.game),undefined,replay.room).run();
    replay = await getReplay(env, input.round,[replay.room]);
  }
  for (let retry = 0; retry < 8; retry += 1) {
    const { game, rawState } = replay;
    const seat = game.seats[player];
    if (!seat) throw new DuelError("这局没有你的席位。", 403);
    if (!changeObservation(seat, input, game.candles.length)) return seat.observations ?? [];
    const state = { ...JSON.parse(rawState), seats: game.seats };
    const result = await env.DB.prepare("UPDATE replays SET state = ? WHERE id = ? AND state = ?")
      .bind(JSON.stringify(state), game.id, rawState).run();
    if (result.meta.changes === 1) return seat.observations;
    replay = await getReplay(env, input.round,[replay.room]);
  }
  throw new DuelError("标记刚刚更新，请重试。", 409);
}

async function observeDuel(env, input, ctx) {
  checkObservation(input);
  const current = await record(env, ctx.duel);
  const live = current && decodeGame(current);
  if (live?.id === input.round && !finished(live)) {
    if (!live.seats.yuan || (input.mode && input.mode !== (live.mode ?? "independent"))) throw new DuelError("对局模式不匹配。", 409);
    const state = await setObservation(env, input, ctx.duel, "yuan");
    return { round: state.round, observations: state.observations, turn: state.turn };
  }
  const replay = await getReplay(env, input.round,[ctx.duel]);
  if (!replay.game.seats.yuan || (input.mode && input.mode !== (replay.game.mode ?? "independent"))) throw new DuelError("这局没有小机的席位。", 403);
  const observations = await observeReplay(env, input, replay, "yuan");
  return { round: replay.game.id, observations, turn: roundTurns(replay.game) };
}

async function observeAgent(request, env, input, ctx) {
  if (input.mode !== undefined && !PLAY_MODES.includes(input.mode)) throw new DuelError("观察标记的模式无效。");
  if (input.mode === "watch") return observePractice(request, env, input, ctx);
  if (MODES.includes(input.mode)) return observeDuel(env, input, ctx);
  // Existing MCP connections omit mode. Resolve the private practice round first,
  // and fall back to the shared duel only when that round does not exist there.
  if (request.headers.has("oai-authenticated-user-id")) {
    try { return await observePractice(request, env, input, ctx); }
    catch (error) { if (!(error instanceof DuelError) || error.status !== 404) throw error; }
  }
  return observeDuel(env, input, ctx);
}

async function postgame(request, env, player, input, ctx) {
  const { game } = await getReplay(env, input?.round,[ctx.duel]);
  if (game.mode === "solo" || !finished(game)) throw new DuelError("双方结算后可以留言。");
  if (input.message !== undefined) {
    if (typeof input.message !== "string" || input.message.length > 100) throw new DuelError("留言最多 100 字。");
    if (input.message.trim()) await sendRoundChat(request, env, player, {round:game.id, mode:game.mode??"independent", message:input.message},ctx);
  }
  const rows = await env.DB.prepare("SELECT sender, body FROM round_chat WHERE round_id = ? AND phase = 'postgame' ORDER BY id DESC").bind(game.id).all();
  const latest = {};
  for (const row of rows.results) if (!Object.hasOwn(latest,row.sender)) latest[row.sender] = row.body;
  return {...(game.postgame??{}), ...latest};
}

async function reviewLikes(env,ctx,kind,round,{agentNote="",humanNote=""}={}){
  const result={agentLiked:false,humanLikedBy:[]};
  if(!agentNote?.trim()&&!humanNote?.trim())return result;
  const rows=await env.DB.prepare("SELECT profile_id,target FROM review_likes WHERE user_id=? AND round_id=? AND kind=?")
    .bind(ctx.family.user,round,kind).all();
  if(agentNote?.trim())result.agentLiked=rows.results.some(row=>row.target==="agent"&&row.profile_id===ctx.profile?.id);
  if(humanNote?.trim())result.humanLikedBy=ctx.family.profiles.filter(profile=>rows.results.some(row=>row.target==="human"&&row.profile_id===profile.id&&(kind==="solo"||profile.id===ctx.profile?.id)));
  return result;
}
async function setReviewLike(env,ctx,kind,round,target,liked,note){
  if(!ctx.profile)profileRequired(ctx.family);
  if(typeof liked!=="boolean")throw new DuelError("点赞状态无效。");
  if(liked&&!note?.trim())throw new DuelError("只有亲笔总结可以点赞。",409);
  const args=[ctx.family.user,ctx.profile.id,round,kind,target];
  if(liked)await env.DB.prepare("INSERT INTO review_likes(user_id,profile_id,round_id,kind,target,liked_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,profile_id,round_id,kind,target) DO NOTHING").bind(...args,new Date().toISOString()).run();
  else await env.DB.prepare("DELETE FROM review_likes WHERE user_id=? AND profile_id=? AND round_id=? AND kind=? AND target=?").bind(...args).run();
  return liked;
}
async function likeHumanNote(env,ctx,kind,round,liked){
  const replay=await getReplay(env,round,[kind==="solo"?ctx.solo:ctx.duel]);
  if(!finished(replay.game))throw new DuelError("请先完成本局。",409);
  await setReviewLike(env,ctx,kind,round,"human",liked,replay.note);
  return {round,note:replay.note,noteLiked:liked};
}
async function likeAgentSummary(env,ctx,kind,round,liked){
  let game;
  if(kind==="watch"){
    if(!ctx.practice)profileRequired(ctx.family);
    const stored=await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot=? AND id=?").bind(ctx.practice.slot,round).first();
    if(!stored)throw new DuelError("没有找到这局已结算的小机复盘。",404);
    game=decodeGame(stored);
  }else game=(await getReplay(env,round,[ctx.duel])).game;
  if(!finished(game))throw new DuelError("请先完成本局。",409);
  await setReviewLike(env,ctx,kind,round,"agent",liked,game.yuanReview);
  return {agentLiked:liked};
}
async function addReviewLikeInbox(env,result,ctx){
  if(!ctx.profile)return result;
  try{
    const rows=await env.DB.prepare("SELECT id,round_id AS round,kind,liked_at AS likedAt FROM review_likes WHERE user_id=? AND profile_id=? AND target='agent' AND agent_read_at IS NULL ORDER BY id LIMIT 21").bind(ctx.family.user,ctx.profile.id).all();
    const items=rows.results.slice(0,20).map(row=>({...row,roundCode:row.round.slice(0,8).toUpperCase(),message:ctx.family.humanName+"喜欢了你在这局写下的总结。"}));
    if(!items.length)return result;
    return {...result,reviewLikeInbox:items,reviewLikeInboxMore:rows.results.length>20,reviewLikeInboxAck:{tool:"duel_postgame",round:"profile:"+ctx.profile.id+":like-ack:"+items.map(row=>row.id).join(",")},reviewLikeInboxPrompt:"人类给你的亲笔总结点了赞。读过后用 reviewLikeInboxAck 确认读取，不需要回复。"};
  }catch(error){console.error("Could not load summary likes",error);return result;}
}
async function acknowledgeReviewLikes(env,ctx,round){
  const ids=round.slice("like-ack:".length).split(",").map(Number);
  if(!ctx.profile||!ids.length||ids.length>20||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw new DuelError("点赞确认编号无效。");
  const write=await env.DB.prepare("UPDATE review_likes SET agent_read_at=? WHERE user_id=? AND profile_id=? AND target='agent' AND agent_read_at IS NULL AND id IN ("+ids.map(()=>"?").join(",")+")").bind(new Date().toISOString(),ctx.family.user,ctx.profile.id,...ids).run();
  return {acknowledged:write.meta.changes};
}

function humanNoteNotificationWrites(env,ctx,replay,note){
  const {kind}=replay.room,round=replay.game.id,user=ctx.family.user;
  const writes=[env.DB.prepare("DELETE FROM review_note_inbox WHERE user_id=? AND round_id=? AND kind=?").bind(user,round,kind)];
  if(note){
    const profiles=kind==="solo"?ctx.family.profiles:[ctx.profile].filter(Boolean);
    const now=new Date().toISOString();
    for(const profile of profiles){
      writes.push(env.DB.prepare("INSERT INTO review_note_inbox(user_id,profile_id,round_id,kind,updated_at) VALUES (?,?,?,?,?)").bind(user,profile.id,round,kind,now));
    }
  }else{
    writes.push(env.DB.prepare("DELETE FROM review_likes WHERE user_id=? AND round_id=? AND kind=? AND target='human'").bind(user,round,kind));
  }
  return writes;
}
async function addHumanReviewInbox(env,result,ctx){
  if(!ctx.profile)return result;
  try {
    const rows=await env.DB.prepare("SELECT n.id,n.round_id AS round,n.kind,n.updated_at AS updatedAt,substr(r.note,1,180) AS preview, length(r.note)>180 AS truncated FROM review_note_inbox n JOIN replays r ON r.id=n.round_id AND r.kind=n.kind WHERE n.user_id=? AND n.profile_id=? AND n.read_at IS NULL AND r.note<>'' AND ((n.kind='solo' AND r.scope=?) OR (n.kind='duel' AND r.scope=?)) ORDER BY n.id LIMIT 6").bind(ctx.family.user,ctx.profile.id,ctx.solo.scope,ctx.duel.scope).all();
    const items=rows.results.slice(0,5).map(row=>({...row,roundCode:row.round.slice(0,8).toUpperCase(),readAction:{tool:row.kind==="solo"?"solo_review":"duel_review",round:row.round,profile_id:ctx.profile.id},readFallback:{tool:"duel_postgame",round:"profile:"+ctx.profile.id+":"+(row.kind==="solo"?"solo:":"review:")+row.round}}));
    if(!items.length)return result;
    return {...result,humanReviewInbox:items,humanReviewInboxMore:rows.results.length>5,humanReviewInboxAck:{tool:"duel_postgame",round:"profile:"+ctx.profile.id+":note-ack:"+items.map(row=>row.id).join(",")},humanReviewInboxPrompt:ctx.family.humanName+"写了或更新了复盘笔记。可用 readAction（旧插件用 readFallback）查看完整笔记和交易，读完后用 humanReviewInboxAck 确认读取；是否点赞由你决定。"};
  }catch(error){console.error("Could not load human review inbox",error);return result;}
}
async function acknowledgeHumanReview(env,ctx,round){
  const ids=round.slice("note-ack:".length).split(",").map(Number);
  if(!ctx.profile||!ids.length||ids.length>5||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw new DuelError("笔记确认编号无效。");
  const write=await env.DB.prepare("UPDATE review_note_inbox SET read_at=? WHERE user_id=? AND profile_id=? AND read_at IS NULL AND id IN ("+ids.map(()=>"?").join(",")+")").bind(new Date().toISOString(),ctx.family.user,ctx.profile.id,...ids).run();
  return {acknowledged:write.meta.changes};
}

async function machineComments(env,ctx,kind,round){
  const rows=await env.DB.prepare("SELECT profile_id,body,updated_at AS updatedAt FROM review_comments WHERE user_id=? AND kind=? AND round_id=? ORDER BY updated_at,profile_id").bind(ctx.family.user,kind,round).all();
  return rows.results.flatMap(row=>{
    const profile=ctx.family.profiles.find(p=>p.id===row.profile_id);
    return profile&&(kind==="solo"||profile.id===ctx.profile?.id)?[{profile_id:profile.id,name:profile.name,body:row.body,updatedAt:row.updatedAt}]:[];
  });
}
async function ownMachineComment(env,ctx,kind,round,comment){
  if(!ctx.profile)return "";
  const args=[ctx.family.user,ctx.profile.id,round,kind];
  if(comment!==undefined){
    if(typeof comment!=="string"||comment.length>COMMENT_LIMIT)throw new DuelError("点评最多 "+COMMENT_LIMIT+" 字。");
    const body=comment.trim();
    if(body)await env.DB.prepare("INSERT INTO review_comments(user_id,profile_id,round_id,kind,body,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,profile_id,kind,round_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at").bind(...args,body,new Date().toISOString()).run();
    else await env.DB.prepare("DELETE FROM review_comments WHERE user_id=? AND profile_id=? AND round_id=? AND kind=?").bind(...args).run();
    return body;
  }
  const row=await env.DB.prepare("SELECT body FROM review_comments WHERE user_id=? AND profile_id=? AND round_id=? AND kind=?").bind(...args).first();
  return row?.body??"";
}
async function saveHumanComment(env,ctx,kind,round,comment){
  if(!ctx.profile)profileRequired(ctx.family);
  const replay=await getReplay(env,round,[kind==="solo"?ctx.solo:ctx.duel]);
  if(!finished(replay.game))throw new DuelError("请先完成本局。",409);
  if(comment===undefined)throw new DuelError("请填写点评。");
  return {round,comment:await ownMachineComment(env,ctx,kind,round,comment)};
}
async function duelReview(env, { round, summary, like_note, comment }, ctx) {
  const saved = await getReplay(env, round,[ctx.duel]);
  const { game } = saved;
  if (game.mode === "solo" || !finished(game)) throw new DuelError("双方结算后可以写对局总结。");
  let text = game.yuanReview ?? "";
  if (summary !== undefined) {
    if (typeof summary !== "string" || summary.length > REVIEW_LIMIT) throw new DuelError("总结最多 1200 字。");
    text = summary.trim();
    const write = env.DB.prepare("UPDATE replays SET state = json_set(state, '$.yuanReview', ?) WHERE id = ?")
      .bind(text, game.id);
    if (saved.unarchived) await env.DB.batch([archiveStatement(env, game, JSON.stringify(game),undefined,saved.room), write]);
    else await write.run();
    if(!text&&game.yuanReview)await env.DB.prepare("DELETE FROM review_likes WHERE user_id=? AND profile_id=? AND round_id=? AND kind='duel' AND target='agent'").bind(ctx.family.user,ctx.profile.id,round).run();
  }
  if(like_note!==undefined)await setReviewLike(env,ctx,"duel",round,"human",like_note,saved.note);
  const likes=await reviewLikes(env,ctx,"duel",round,{agentNote:text,humanNote:saved.note});
  const ownComment=await ownMachineComment(env,ctx,"duel",round,comment);
  const view = publicGame(game, "xixi");
  return {
    round: game.id, roundCode: view.roundCode, summary: text, humanNote:saved.note, comment:ownComment, agentLiked:likes.agentLiked, noteLiked:likes.humanLikedBy.some(p=>p.id===ctx.profile?.id), market: view.market,
    xixi: { gain: view.yours.gain, trades: completedTrades(view, "xixi") },
    yuan: { gain: view.opponent.gain, trades: completedTrades(view, "yuan") }
  };
}

const roundedPercent = value => Math.round(value * 100) / 100;

// Compact, read-only projections keep large candle arrays out of MCP responses.
function soloReviewProjection(game, detailed = false) {
  if (game.mode !== "solo" || !finished(game)) throw new DuelError("这局还没有完成单人结算。", 409);
  const view = publicGame(game, "xixi");
  const history = game.seats.xixi.history;
  const opening = lookback(game);
  let cash = STARTING_CASH;
  let units = 0;
  let highestEquity = STARTING_CASH;
  let maxDrawdown = 0;
  let peakGain = 0;
  let investedDays = 0;
  const steps = [];

  for (const [index, step] of history.entries()) {
    const candle = game.candles[opening + index];
    const { action, note } = step.move;
    const open = candle[1], close = candle[4];
    if (action === "buy") {
      units = cash / open;
      cash = 0;
    } else if (action === "sell") {
      cash += units * open;
      units = 0;
    }
    if (units > 0) investedDays++;
    const settlement = index === history.length - 1 && units > 0;
    if (settlement) {
      cash += units * close;
      units = 0;
    }
    const equity = cash + units * close;
    highestEquity = Math.max(highestEquity, equity);
    peakGain = Math.max(peakGain, (equity / STARTING_CASH - 1) * 100);
    maxDrawdown = Math.max(maxDrawdown, (highestEquity - equity) / highestEquity * 100);
    if (detailed) steps.push({
      day: index + 1, date: candle[0], action,
      ...(note ? { note } : {}),
      open, close,
      ...(action === "buy" || action === "sell" ? { fillPrice: open } : {}),
      ...(settlement ? { settlementPrice: close } : {}),
      investedAtClose: units > 0,
      equityGain: roundedPercent((equity / STARTING_CASH - 1) * 100)
    });
  }

  const card = settlementRoundCard(view, "xixi");
  const trades = completedTrades(view, "xixi").map((trade, index) => {
    const trend = card.trades[index]?.entry.prior5Trend;
    const later = trade.settlement ? [] : game.candles.slice(trade.sell.bar, trade.sell.bar + 3);
    return {
      buyDay: trade.entryStep, buyDate: game.candles[trade.buy.bar - 1][0],
      buyPrice: trade.buy.price,
      ...(trade.buy.note ? { buyNote: trade.buy.note } : {}),
      sellDay: trade.exitStep, sellDate: game.candles[trade.sell.bar - 1][0],
      sellPrice: trade.sell.price,
      ...(trade.sell.note ? { sellNote: trade.sell.note } : {}),
      settlement: trade.settlement, heldDays: trade.heldDays,
      gain: roundedPercent(trade.gain),
      peakCloseGain: roundedPercent(trade.peakGain),
      worstIntradayGain: roundedPercent(trade.drawdown),
      ...(Number.isFinite(trend) ? { priorFiveDayTrend: roundedPercent(trend) } : {}),
      ...(later.length === 3 ? {
        nextThreeDayHighestCloseGain: roundedPercent(priceChange(
          trade.sell.price, Math.max(...later.map(row => row[4]))))
      } : {})
    };
  });
  const gain = roundedPercent(view.yours.gain);
  return {
    round: game.id, retrain: Boolean(game.retrain), code: view.roundCode, instrument: game.name, symbol: game.symbol,
    totalDays: roundTurns(game), tradingFrom: view.market.tradingFrom, tradingTo: view.market.to,
    gain, marketGain: roundedPercent(view.market.gain),
    buyCount: trades.length, profitableTrades: trades.filter(trade => trade.gain > 0).length,
    losingTrades: trades.filter(trade => trade.gain < 0).length, investedDays,
    highestCloseGain: roundedPercent(peakGain),
    givebackFromHighestClose: roundedPercent(peakGain - gain),
    maxCloseToCloseDrawdown: roundedPercent(maxDrawdown),
    autoReview: { ...card.headline, version: card.version, headlineVersion: card.headlineVersion }, trades,
    ...(detailed ? { steps } : {})
  };
}

async function soloReview(request, env, input, ctx) {
  if (!request.headers.get("oai-authenticated-user-id")) {
    throw new DuelError("请通过已登录的游戏插件读取单人复盘。", 401);
  }
  const source = input.source ?? "web";
  if (source !== "web" && source !== "practice") throw new DuelError("单人记录来源无效。");
  if((input.like_note!==undefined||input.comment!==undefined)&&(source!=="web"||!input.round))throw new DuelError("请指定人类已完成的单人记录。");
  if (input.round !== undefined) {
    if (typeof input.round !== "string" || !/^[0-9a-f-]{36}$/i.test(input.round)) {
      throw new DuelError("单人复盘编号无效。");
    }
    let game;
    if (source === "web") {
      const replay=await getReplay(env,input.round,[ctx.solo]);
      game=replay.game;
      if(input.like_note!==undefined)await setReviewLike(env,ctx,"solo",input.round,"human",input.like_note,replay.note);
      const likes=await reviewLikes(env,ctx,"solo",input.round,{humanNote:replay.note});
      return {...soloReviewProjection(game,true),humanNote:replay.note,...(input.profile_id||ctx.family.profiles.length===1?{noteLiked:likes.humanLikedBy.some(p=>p.id===ctx.profile?.id),comment:await ownMachineComment(env,ctx,"solo",input.round,input.comment)}:{})};
    } else {
      const room = ctx.practice;
      const stored = await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?")
        .bind(room.slot, input.round).first();
      const live = stored ? null : await record(env, room);
      if (!stored && (!live || decodeGame(live).id !== input.round)) {
        throw new DuelError("没找到这局练习复盘。", 404);
      }
      game = decodeGame(stored ?? live);
    }
    return soloReviewProjection(game, true);
  }

  const limit = input.limit ?? 10, offset = input.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20 ||
      !Number.isInteger(offset) || offset < 0 || offset > 10000) {
    throw new DuelError("请使用有效的复盘页码和数量。");
  }
  let rows, total;
  if (source === "web") {
    [rows, total] = await Promise.all([
      env.DB.prepare("SELECT completed_at, state FROM replays WHERE kind = 'solo' AND scope = ? ORDER BY completed_at DESC, id DESC LIMIT ? OFFSET ?")
        .bind(ctx.solo.scope,limit, offset).all(),
      env.DB.prepare("SELECT count(*) AS count FROM replays WHERE kind = 'solo' AND scope = ?").bind(ctx.solo.scope).first()
    ]);
  } else {
    const room = ctx.practice;
    [rows, total] = await Promise.all([
      env.DB.prepare("SELECT completed_at, state FROM solo_session_history WHERE slot = ? ORDER BY completed_at DESC, id DESC LIMIT ? OFFSET ?")
        .bind(room.slot, limit, offset).all(),
      env.DB.prepare("SELECT count(*) AS count FROM solo_session_history WHERE slot = ?").bind(room.slot).first()
    ]);
  }
  return {
    source, total: total.count, offset,
    nextOffset: offset + rows.results.length < total.count ? offset + rows.results.length : null,
    records: rows.results.map(row => ({ completedAt: row.completed_at, ...soloReviewProjection(decodeGame(row)) }))
  };
}

const replayClose = "json_extract(state, '$.candles[#-1][4]')";
const replayOpeningClose = `json_extract(state, '$.candles[#-' ||
  (coalesce(json_extract(state, '$.turns'), ${DEFAULT_TURNS}) + 1) || '][4]')`;
const replayYuanEquity = `(coalesce(json_extract(state, '$.seats.yuan.cash'), json_extract(state, '$.accounts.yuan.cash')) +
  coalesce(json_extract(state, '$.seats.yuan.units'), json_extract(state, '$.accounts.yuan.units')) * ${replayClose})`;
const replayYuanGain = `((${replayYuanEquity} / ${STARTING_CASH}.0 - 1) * 100)`;
const replayDifference = `(${STARTING_CASH} * (1 + gain / 100.0) - ${replayYuanEquity})`;
const replayWinner = `CASE WHEN ${replayDifference} IS NULL THEN NULL
  WHEN abs(${replayDifference}) < 0.000001 THEN 'tie'
  WHEN ${replayDifference} > 0 THEN 'xixi' ELSE 'yuan' END`;

function replayColumns(kind) {
  let columns = `id, completed_at, gain, traded, instrument, symbol, first_day, last_day, tags, coalesce(json_extract(state, '$.favorite'), 0) AS favorite, coalesce(json_extract(state, '$.retrain'), 0) AS retrain,
    ${replayClose} AS close,
    ${replayOpeningClose} AS opening_close`;
  if (kind === "duel") {
    columns += `, ${replayYuanGain} AS opponent_gain, ${replayWinner} AS winner,
      exists (
        select 1 from json_each(coalesce(json_extract(state, '$.seats.yuan.history'), json_extract(state, '$.history'))) AS step
        where coalesce(json_extract(step.value, '$.move.action'), json_extract(step.value, '$.moves.yuan.action')) = 'buy'
      ) AS yuan_traded`;
  }
  return columns;
}

function replayEntry({ tags, close, opening_close, opponent_gain, yuan_traded, winner, ...row }) {
  const entry = { ...row, retrain: Boolean(row.retrain), tags: JSON.parse(tags) };
  if (close > 0 && opening_close > 0) entry.marketGain = priceChange(opening_close, close);
  if (Number.isFinite(opponent_gain)) {
    Object.assign(entry, { opponentGain: opponent_gain, opponentTraded: Boolean(yuan_traded), winner });
  }
  return entry;
}

async function replayHistory(env, kind, params, room, ctx) {
  const filter = params.get("filter") ?? params.get("loss") ?? "all";
  const filters = {
    all: "",
    favorite: " AND json_extract(state, '$.favorite') = 1",
    // Keep these legacy API filters compatible with older clients.
    retrain: " AND coalesce(json_extract(state, '$.retrain'),0) = 1",
    blind: " AND coalesce(json_extract(state, '$.retrain'),0) = 0",
    xixi_profit: " AND gain > 0.000001",
    xixi: " AND gain < -0.000001",
    yuan_profit: ` AND ${replayYuanGain} > 0.000001`,
    yuan: ` AND ${replayYuanGain} < -0.000001`,
    both_profit: ` AND gain > 0.000001 AND ${replayYuanGain} > 0.000001`,
    both: ` AND gain < -0.000001 AND ${replayYuanGain} < -0.000001`
  };
  if (!Object.hasOwn(filters, filter) ||
    (kind === "solo" && ["yuan","yuan_profit","both","both_profit"].includes(filter)) ||
    (kind === "duel" && ["retrain","blind"].includes(filter))) {
    throw new DuelError("请选择有效的历史筛选条件。");
  }

  const before = params.get("before");
  if (before !== null && (!before || before.length > 150)) throw new DuelError("复盘编号无效。");
  const dateKey = "coalesce(completed_at, '')";
  const cursor = before === null ? "" : ` AND (${dateKey}, id) <
    (SELECT ${dateKey}, id FROM replays WHERE id = ? AND kind = ? AND scope = ?)`;
  const pageSize = 24;
  const commented = "EXISTS (SELECT 1 FROM review_comments c WHERE c.user_id=? AND c.kind=replays.kind AND c.round_id=replays.id" +
    (kind==="duel"?" AND c.profile_id=?":"") + ") AS commented";
  const page = env.DB.prepare("SELECT " + replayColumns(kind) + ", " + commented + " FROM replays WHERE kind = ? AND scope = ?" +
    filters[filter] + cursor + ` ORDER BY ${dateKey} DESC, id DESC LIMIT ?`)
    .bind(ctx.family.user,...(kind==="duel"?[ctx.profile.id]:[]),kind,room.scope, ...(before === null ? [] : [before, kind,room.scope]), pageSize + 1);

  const counts = kind === "duel" ? `count(*) AS total,
    count(CASE WHEN winner = 'xixi' THEN 1 END) AS xixi,
    count(CASE WHEN winner = 'yuan' THEN 1 END) AS yuan,
    count(CASE WHEN winner = 'tie' THEN 1 END) AS ties` : "count(*) AS total, count(CASE WHEN coalesce(json_extract(state, '$.retrain'),0) = 1 THEN 1 END) AS retrains";
  const population = kind === "duel" ? `(SELECT ${replayWinner} AS winner FROM replays WHERE kind = ? AND scope = ?)`
    : "replays WHERE kind = ? AND scope = ?";
  const queries = [page];
  if (before === null) queries.push(env.DB.prepare("SELECT " + counts + " FROM " + population).bind(kind,room.scope));
  const [pageResult, totalsResult] = await env.DB.batch(queries);
  const rows = pageResult.results.slice(0, pageSize).map(replayEntry);
  return {
    rows,
    next: pageResult.results.length > pageSize ? rows.at(-1).id : null,
    ...(totalsResult ? { totals: totalsResult.results[0] } : {})
  };
}

// Shared range rules for both the normal replay archive and the practice desk.
function replayRange(params) {
  const order = " ORDER BY completed_at DESC, id DESC";
  if (params.get("all") === "1") return { sql: order, args: [] };
  const recent = params.get("limit");
  if (recent) {
    const limit = Number(recent);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new DuelError("最近局数请输入 1 到 500。");
    return { sql: order + " LIMIT ?", args: [limit] };
  }
  const day = params.get("day");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(day ?? "") && Date.parse(day + "T00:00:00+08:00");
  if (!Number.isFinite(start)) throw new DuelError("请选择训练日期。");
  const iso = new Date(start).toISOString();
  if (new Date(start + 28_800_000).toISOString().slice(0, 10) !== day) throw new DuelError("请选择有效的训练日期。");
  const end = new Date(start + 86_400_000).toISOString();
  return { sql: " AND completed_at >= ? AND completed_at < ?" + order, args: [iso, end] };
}

async function replayList(env, params, ctx) {
  const kind = params.get("kind") === "duel" ? "duel" : "solo";
  const room=kind==="duel"?ctx.duel:ctx.solo;
  if(!room)return params.get("history")==="1"?{rows:[],next:null,totals:{total:0,xixi:0,yuan:0,ties:0}}:[];
  if (params.get("history") === "1") return replayHistory(env, kind, params,room,ctx);
  const range = replayRange(params);
  const query = env.DB.prepare("SELECT " + replayColumns(kind) + " FROM replays WHERE kind = ? AND scope = ? AND coalesce(json_extract(state, '$.retrain'),0) = 0" + range.sql)
    .bind(kind,room.scope, ...range.args);
  return (await query.all()).results.map(replayEntry);
}

// A completed live round is included only if it has not yet been archived.
const practiceCompleted = `WITH completed AS (
    SELECT id, completed_at, state FROM solo_session_history WHERE slot = ?
    UNION ALL
    SELECT json_extract(live.state, '$.id'), json_extract(live.state, '$.completedAt'), live.state
    FROM solo_sessions AS live WHERE live.slot = ?
      AND json_extract(live.state, '$.mode') = 'solo'
      AND json_array_length(live.state, '$.seats.xixi.history') = coalesce(json_extract(live.state, '$.turns'), ${DEFAULT_TURNS})
      AND NOT EXISTS (SELECT 1 FROM solo_session_history AS archived
        WHERE archived.slot = live.slot AND archived.id = json_extract(live.state, '$.id'))
  )`;
const practiceGain = `((json_extract(state, '$.seats.xixi.cash') +
  json_extract(state, '$.seats.xixi.units') * ${replayClose}) / ${STARTING_CASH}.0 - 1) * 100`;

async function practiceAnalysis(env, room, params) {
  const range = replayRange(params);
  const query = env.DB.prepare(`${practiceCompleted} SELECT id, completed_at, '[]' AS tags,
    ${practiceGain} AS gain,
    exists (SELECT 1 FROM json_each(json_extract(state, '$.seats.xixi.history')) AS step
      WHERE json_extract(step.value, '$.move.action') = 'buy') AS traded,
    ${replayClose} AS close, ${replayOpeningClose} AS opening_close
    FROM completed WHERE 1=1` + range.sql)
    .bind(room.slot, room.slot, ...range.args);
  return (await query.all()).results.map(replayEntry);
}

async function replayRoute(request, env, url, ctx) {
  if (request.method === "GET") {
    const id = url.searchParams.get("round");
    if (!id) return json(await replayList(env, url.searchParams,ctx));
    const { game, tags, note, room } = await getReplay(env, id,[ctx.solo,ctx.duel]);
    const likes=await reviewLikes(env,ctx,room.kind,id,{agentNote:game.yuanReview,humanNote:note});
    return json({ ...await withAfterCandles(game, publicGame(game, "xixi")), tags, note, favorite: Boolean(game.favorite), yuanReview: game.yuanReview ?? "",...likes,machineComments:await machineComments(env,ctx,room.kind,id) });
  }
  if (request.method === "POST" && request.headers.get("Origin") === url.origin) {
    const input = await readJson(request);
    if (input?.action === "postgame") return json(await postgame(request,env, "xixi", input,ctx));
    if(input?.action==="like-summary")return json(await likeAgentSummary(env,ctx,"duel",input.round,input.liked));
    const replay = await getReplay(env, input?.round,[ctx.solo,ctx.duel]);
    if (input.action === "observe") return json({ observations: await observeReplay(env, input, replay) });
    if (input.action === "favorite") {
      if (typeof input.favorite !== "boolean") throw new DuelError("收藏状态无效。");
      const write = env.DB.prepare("UPDATE replays SET state = json_set(state, '$.favorite', ?) WHERE id = ?")
        .bind(input.favorite ? 1 : 0, replay.game.id);
      if (replay.unarchived) await env.DB.batch([archiveStatement(env, replay.game, JSON.stringify(replay.game),undefined,replay.room), write]);
      else await write.run();
      return json({ favorite: input.favorite });
    }
    if (input.action === "annotate") {
      const tags = Array.isArray(input.tags) ? REVIEW_TAGS.filter(tag => input.tags.includes(tag)) : [];
      if (replay.tags.includes("加仓扩大亏损")) tags.push("加仓扩大亏损");
      const note = typeof input.note === "string" ? input.note.trim().slice(0, 1200) : "";
      const write = env.DB.prepare("UPDATE replays SET tags = ?, note = ? WHERE id = ?").bind(JSON.stringify(tags), note, replay.game.id);
      const statements=[...(replay.unarchived?[archiveStatement(env,replay.game,JSON.stringify(replay.game),undefined,replay.room)]:[]),write];
      if(note!==replay.note)statements.push(...humanNoteNotificationWrites(env,ctx,replay,note));
      if(statements.length>1)await env.DB.batch(statements);else await write.run();
      return json({ tags, note });
    }
  }
  return json({ error: "没有这个入口。" }, 404);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new DuelError("没有收到有效的请求内容。");
  }
}

function soloPracticeResponse(game, newCandleOnly) {
  if (game.phase === "idle") return { phase: "idle" };
  const day = game.completed;
  const tip = game.openingBar + day;
  const candles = game.candles.slice(newCandleOnly ? -1 : -LOOKBACK)
    .map(([bar, ...values]) => [bar - game.openingBar, ...values]);
  const fills = game.markers.filter(mark => mark.bar === tip).map(mark => ({
    action: mark.side === "B" ? "buy" : "sell",
    price: mark.price,
    ...(mark.note ? { note: mark.note } : {}),
    ...(mark.settlement ? { settlement: true } : {})
  }));
  return {
    round: game.round,
    round_code: game.roundCode,
    phase: game.phase,
    day,
    total: game.total,
    ...(game.phase === "playing" ? { turn: game.turn, allowed: game.allowed } : {}),
    candles,
    invested: game.yours.invested,
    gain: Number(game.yours.gain.toFixed(2)),
    ...(game.yours.invested ? { entry_price: game.markers.at(-1).price } : {}),
    ...(fills.length ? { fills } : {}),
    ...(game.phase === "finished" ? {
      market: { ...game.market, gain: Number(game.market.gain.toFixed(2)) },
      review: reviewRoundPlayer(game, "xixi")
    } : {})
  };
}

function practiceRecord(game) {
  const { market, yours, roundCode } = publicGame(game, "xixi");
  return {
    id: game.id, code: roundCode, name: market.name, symbol: market.symbol,
    gain: yours.gain, favorite: Boolean(game.favorite)
  };
}

function watchPractice(game) {
  const projection = publicGame(game, "xixi");
  if (projection.phase === "finished") {
    projection.review = reviewRoundPlayer(projection, "xixi");
    projection.favorite = Boolean(game.favorite);
    projection.yuanReview = game.yuanReview ?? "";
  } else if (game) {
    projection.watchMoves = game.seats.xixi.history.map(step => step.move);
  }
  return projection;
}

// Practice observations are stored on the same private practice round as its trades.
async function observePractice(request, env, input, ctx) {
  checkObservation(input);
  const room = ctx.practice;
  const current = await record(env, room);
  const live = current && decodeGame(current);
  if (live?.id === input.round && !finished(live)) {
    const state = await setObservation(env, input, room);
    return { round: state.round, observations: state.observations, turn: state.turn };
  }
  for (let retry = 0; retry < 8; retry++) {
    const saved = await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?")
      .bind(room.slot, input.round).first();
    if (!saved) throw new DuelError("没有找到可标记的小机对局。", 404);
    const game = decodeGame(saved);
    const seat = game.seats.xixi;
    if (!finished(game)) throw new DuelError("这局尚未结算。", 409);
    if (!changeObservation(seat, input, game.candles.length)) return { round: game.id, observations: seat.observations ?? [], turn: roundTurns(game) };
    const result = await env.DB.prepare("UPDATE solo_session_history SET state = ? WHERE slot = ? AND id = ? AND state = ?")
      .bind(JSON.stringify(game), room.slot, game.id, saved.state).run();
    if (result.meta.changes === 1) return { round: game.id, observations: seat.observations, turn: roundTurns(game) };
  }
  throw new DuelError("标记刚刚更新，请重试。",409);
}

async function watchReview(request, env, input, ctx) {
  const room = ctx.practice;
  if (typeof input.round !== "string" || !input.round || input.round.length > 150) throw new DuelError("复盘编号无效。");
  if (input.favorite !== undefined && typeof input.favorite !== "boolean") throw new DuelError("收藏状态无效。");
  if (input.summary !== undefined && (typeof input.summary !== "string" || !input.summary.trim() || input.summary.length > REVIEW_LIMIT)) throw new DuelError("请填写有效的总结。");
  for (let retry=0; retry<8; retry++) {
    const saved=await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?").bind(room.slot,input.round).first();
    if (!saved) throw new DuelError("没有找到这局已结算的小机复盘。",404);
    const game=decodeGame(saved);
    if (!finished(game)) throw new DuelError("请先结算。",409);
    if (input.summary !== undefined) game.yuanReview=input.summary.trim();
    if (input.favorite !== undefined) game.favorite=input.favorite;
    if (input.summary !== undefined || input.favorite !== undefined) {
      const write=await env.DB.prepare("UPDATE solo_session_history SET state = ? WHERE slot = ? AND id = ? AND state = ?").bind(JSON.stringify(game),room.slot,game.id,saved.state).run();
      if (write.meta.changes !== 1) continue;
    }
    return {...soloReviewProjection(game,true),summary:game.yuanReview ?? "",favorite:Boolean(game.favorite),...await reviewLikes(env,ctx,"watch",game.id,{agentNote:game.yuanReview})};
  }
  throw new DuelError("复盘刚刚更新，请重试。",409);
}

async function practiceHistory(env, room, params) {
  const filter = params.get("filter") ?? "all";
  const filters = {
    all: "",
    favorite: " AND json_extract(state, '$.favorite') = 1",
    xixi_profit: ` AND ${practiceGain} > 0.000001`,
    xixi: ` AND ${practiceGain} < -0.000001`
  };
  if (!Object.hasOwn(filters, filter)) throw new DuelError("请选择有效的历史筛选条件。");
  const before = params.get("before");
  if (before !== null && (!before || before.length > 150)) throw new DuelError("复盘编号无效。");
  const dateKey = "coalesce(completed_at, '')";
  const cursor = before === null ? "" : ` AND (${dateKey}, id) <
    (SELECT ${dateKey}, id FROM completed WHERE id = ?)`;
  const pageSize = 24;
  const page = await env.DB.prepare(`${practiceCompleted} SELECT id, state FROM completed WHERE 1=1` +
    filters[filter] + cursor + ` ORDER BY ${dateKey} DESC, id DESC LIMIT ?`)
    .bind(room.slot, room.slot, ...(before === null ? [] : [before]), pageSize + 1).all();
  const rows = page.results.slice(0, pageSize).map(row => practiceRecord(decodeGame(row)));
  const next = page.results.length > pageSize ? rows.at(-1).id : null;
  return { rows, next };
}

async function practiceWatchSnapshot(env,ctx,game){
  const view=await withAfterCandles(game,watchPractice(game));
  return {...view,...await reviewLikes(env,ctx,"watch",game?.id,{agentNote:game?.yuanReview})};
}
async function practiceWatchRoute(request, env, url, ctx) {
  const room = ctx.practice;
  if (url.searchParams.get("analysis") === "1") return json(await practiceAnalysis(env, room, url.searchParams));
  if (url.searchParams.get("history") === "1") return json(await practiceHistory(env, room, url.searchParams));
  const current = await record(env, room);
  const live = current && decodeGame(current);
  if (url.searchParams.has("records")) {
    const saved = (await env.DB.prepare(
      "SELECT state FROM solo_session_history WHERE slot = ? ORDER BY completed_at DESC, id DESC LIMIT 50"
    ).bind(room.slot).all()).results;
    const recent = saved.map(row => practiceRecord(decodeGame(row)));
    if (live && finished(live) && !recent.some(item => item.id === live.id)) recent.unshift(practiceRecord(live));
    return json(recent);
  }
  const id = url.searchParams.get("round");
  if (!id || id === live?.id) {
    if (live && finished(live)) {
      const archived = await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?").bind(room.slot, live.id).first();
      if (archived) return json(await practiceWatchSnapshot(env,ctx,decodeGame(archived)));
    }
    return json(await practiceWatchSnapshot(env,ctx,live));
  }
  const saved = await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?").bind(room.slot, id).first();
  if (!saved) throw new DuelError("没找到这局单人复盘。", 404);
  return json(await practiceWatchSnapshot(env,ctx,decodeGame(saved)));
}

const CHAT_COLUMNS = "id, sender, day, body, sent_at AS sentAt, phase";

async function chatRound(request, env, round, mode, ctx) {
  if (!PLAY_MODES.includes(mode) || typeof round !== "string" || !round || round.length > 150) {
    throw new DuelError("请先打开要留言的对局。");
  }
  const watching = mode === "watch";
  const room = watching ? ctx.practice : ctx.duel;
  const current = await record(env, room);
  const live = current && decodeGame(current);
  if (live?.id === round) return { game: live, room, revision: current.revision };
  if (watching) {
    const saved = await env.DB.prepare("SELECT state FROM solo_session_history WHERE slot = ? AND id = ?")
      .bind(room.slot, round).first();
    if (saved) return { game: decodeGame(saved) };
  } else {
    const { game } = await getReplay(env, round,[ctx.duel]);
    if (game.mode !== "solo") return { game };
  }
  throw new DuelError("没有找到这局的留言。", 404);
}

async function recentRoundChat(env, round, limit) {
  const result = await env.DB.prepare("SELECT " + CHAT_COLUMNS +
    " FROM round_chat WHERE round_id = ? ORDER BY id DESC LIMIT ?").bind(round, limit).all();
  return result.results.reverse();
}

async function readRoundChat(request, env, { round, mode, after },ctx) {
  const { game, room } = await chatRound(request, env, round, mode,ctx);
  const phase=finished(game)?"postgame":"play", canSend=Boolean(room)||phase==="postgame";
  if (after === undefined) {
    return { round, canSend, phase, messages: await recentRoundChat(env, round, 30) };
  }
  if (!Number.isSafeInteger(after) || after < 0) throw new DuelError("留言位置无效。");
  const limit = 50;
  const result = await env.DB.prepare("SELECT " + CHAT_COLUMNS +
    " FROM round_chat WHERE round_id = ? AND id > ? ORDER BY id LIMIT ?").bind(round, after, limit + 1).all();
  return { round, canSend, phase, messages: result.results.slice(0, limit), more: result.results.length > limit };
}

async function sendRoundChat(request, env, sender, { round, mode, message, client_id: clientId },ctx) {
  const body = typeof message === "string" ? message.trim() : "";
  if (!body || body.length > CHAT_LIMIT) throw new DuelError("请写 1 到 " + CHAT_LIMIT + " 个字的留言。");
  if (clientId !== undefined && (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(clientId))) {
    throw new DuelError("留言编号无效。");
  }
  for (let retry = 0; retry < 8; retry += 1) {
    const { game, room, revision } = await chatRound(request, env, round, mode,ctx);
    if (clientId !== undefined) {
      const existing = await env.DB.prepare("SELECT " + CHAT_COLUMNS +
        " FROM round_chat WHERE round_id = ? AND sender = ? AND client_id = ?")
        .bind(round, sender, clientId).first();
      if (existing) return { round, message: existing };
    }
    const phase=finished(game)?"postgame":"play";
    if (!room && phase!=="postgame") throw new DuelError("这是未完成的历史对局。", 409);
    const seat = mode === "watch" ? "xixi" : sender;
    const day = game.seats[seat].history.length;
    const sentAt = new Date().toISOString();
    // A live flip/restart may change the phase. An archived, completed round
    // is immutable and accepts postgame dialogue after the next round starts.
    const guard=room?" WHERE EXISTS (SELECT 1 FROM "+room.table+" WHERE slot = ? AND revision = ?)":" WHERE 1";
    const inserted = await env.DB.prepare("INSERT INTO round_chat (round_id, sender, day, body, sent_at, client_id, phase) " +
      "SELECT ?, ?, ?, ?, ?, ?, ?" + guard + " ON CONFLICT(round_id, sender, client_id) DO NOTHING RETURNING " + CHAT_COLUMNS)
      .bind(round, sender, day, body, sentAt, clientId ?? null, phase, ...(room?[room.slot,revision]:[])).first();
    if (inserted) return { round, message: inserted };
  }
  throw new DuelError("刚好翻了几根，留言没发出去，可以重试。", 409);
}

function playMcpChat(request, env, input,ctx) {
  if (!request.headers.get("oai-authenticated-user-id")) throw new DuelError("请通过已登录的游戏插件留言。", 401);
  return input.message === undefined ? readRoundChat(request, env, input,ctx) : sendRoundChat(request, env, "yuan", input,ctx);
}

const INBOX_SCOPE = "(EXISTS (SELECT 1 FROM replays r WHERE r.id = round_chat.round_id AND r.kind = 'duel' AND r.scope = ?) OR EXISTS (SELECT 1 FROM solo_session_history h WHERE h.id = round_chat.round_id AND h.slot = ?))";
async function addPostgameInbox(request, env, result,ctx) {
  if (!request.headers.get("oai-authenticated-user-id")) return result;
  try {
    const slot=ctx.practice.slot;
    const rows=await env.DB.prepare("SELECT "+CHAT_COLUMNS+", round_id AS round, COALESCE((SELECT COALESCE(json_extract(r.state, '$.mode'),'independent') FROM replays r WHERE r.id=round_chat.round_id AND r.kind='duel'), 'watch') AS mode FROM round_chat WHERE phase='postgame' AND sender='xixi' AND agent_read_at IS NULL AND "+INBOX_SCOPE+" ORDER BY id LIMIT 21").bind(ctx.duel.scope,slot).all();
    const messages=rows.results.filter(row=>Number.isSafeInteger(row.id)).slice(0,20);
    if (!messages.length) return result;
    const ack={tool:"duel_postgame",round:"chat-ack:"+messages.map(m=>m.id).join(",")};
    return {...result,postgameInbox:messages,postgameInboxMore:rows.results.length>20,postgameInboxAck:ack,
      postgameInboxPrompt:"有尚未确认读取的赛后留言。请读完人类的留言后，用 postgameInboxAck 指定的 duel_postgame 调用确认读取。如想回复，请用 duel_chat 传原局 round/mode；旧连接可用 duel_postgame round=chat:<mode>:<round ID>。收到不等于必须回复。"};
  } catch(error){console.error("Could not load postgame inbox",error);return result;}
}
async function acknowledgePostgame(request,env,round,ctx) {
  const slot=ctx.practice.slot;
  const values=round.slice("chat-ack:".length).split(",");
  if (!values.length||values.length>20||values.some(v=>!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<=0)) throw new DuelError("留言确认编号无效。");
  const ids=[...new Set(values.map(Number))];
  const result=await env.DB.prepare("UPDATE round_chat SET agent_read_at=? WHERE phase='postgame' AND sender='xixi' AND agent_read_at IS NULL AND id IN ("+ids.map(()=>"?").join(",")+") AND "+INBOX_SCOPE).bind(new Date().toISOString(),...ids,ctx.duel.scope,slot).run();
  return {acknowledged:result.meta.changes};
}
function playMcpPostgame(request, env, input,ctx) {
  if(typeof input.round==="string"&&input.round.startsWith("comment:")){
    const [kind,round,extra]=input.round.slice(8).split(":");
    if(!["duel","solo"].includes(kind)||!round||extra!==undefined)throw new DuelError("点评参数无效。");
    return saveHumanComment(env,ctx,kind,round,input.message);
  }
  if(typeof input.round==="string"&&input.round.startsWith("note-ack:"))return acknowledgeHumanReview(env,ctx,input.round);
  if(typeof input.round==="string"&&input.round.startsWith("like-ack:"))return acknowledgeReviewLikes(env,ctx,input.round);
  if(typeof input.round==="string"&&input.round.startsWith("like:")){
    const [kind,round,extra]=input.round.slice(5).split(":");
    if(!["duel","solo"].includes(kind)||!round||extra!==undefined||!["mark","unmark"].includes(input.message))throw new DuelError("点赞参数无效。");
    return likeHumanNote(env,ctx,kind,round,input.message==="mark");
  }
  if (typeof input.round === "string" && input.round.startsWith("chat-ack:")) {
    if (input.message!==undefined) throw new DuelError("确认读取不需要留言文本。");
    return acknowledgePostgame(request,env,input.round,ctx);
  }
  if (typeof input.round === "string" && input.round.startsWith("watch-review:")) return watchReview(request,env,{round:input.round.slice(13),summary:input.message},ctx);
  if (typeof input.round === "string" && input.round.startsWith("watch-favorite:")) {
    if (!["mark","unmark"].includes(input.message)) throw new DuelError("收藏状态无效。");
    return watchReview(request,env,{round:input.round.slice(15),favorite:input.message==="mark"},ctx);
  }
  if (typeof input.round === "string" && input.round.startsWith("observe:")) {
    const [round, turn, bar, extra] = input.round.slice(8).split(":");
    if (!round || !/^\d+$/.test(turn ?? "") || !/^\d+$/.test(bar ?? "") || extra !== undefined || !["mark","unmark"].includes(input.message)) throw new DuelError("标记参数无效。");
    return observeAgent(request, env, { round, turn: Number(turn), bar: Number(bar), marked: input.message === "mark" },ctx);
  }
  // Existing connections may still expose only the original award-note tool.
  if (typeof input.round === "string" && input.round.startsWith("solo:")) {
    if (input.message !== undefined) throw new DuelError("单人复盘是只读的，不能通过此入口留言。");
    const target = input.round.slice(5);
    if (target === "list") return soloReview(request, env, { limit: 10 },ctx);
    if (/^list:\d{1,5}$/.test(target)) {
      return soloReview(request, env, { offset: Number(target.slice(5)), limit: 10 },ctx);
    }
    return soloReview(request, env, { round: target },ctx);
  }
  if (typeof input.round === "string" && input.round.startsWith("chat:")) {
    const [mode, round, extra] = input.round.slice(5).split(":");
    if (extra !== undefined) throw new DuelError("留言对局编号无效。");
    return playMcpChat(request, env, { mode, round, message: input.message },ctx);
  }
  if (typeof input.round === "string" && input.round.startsWith("review:")) {
    return duelReview(env, { round: input.round.slice(7), summary: input.message },ctx);
  }
  return postgame(request,env, "yuan", input,ctx);
}

async function addRecentChat(env, state) {
  if (!state.round) return state;
  try {
    const messages = await recentRoundChat(env, state.round, 12);
    if (messages.length) return {
      ...state, chat: messages,
      chatReplyFallback: { tool: "duel_postgame", round: "chat:" + state.mode + ":" + state.round }
    };
  } catch (error) {
    console.error("Could not load round chat", error);
  }
  return state;
}

async function addReviewPrompt(env, state, request,ctx) {
  if (state.phase === "finished" && state.mode === "watch") {
    try {
      const review=await watchReview(request,env,{round:state.round},ctx);
      if (!review.summary) return {...state,reviewPrompt:"小机玩已结算，请用 watch_review 读交易并写自己的复盘总结，可以自主决定是否收藏。旧连接用 duel_postgame 的 watch-review:<round ID>，收藏用 watch-favorite:<round ID> 加 message=mark 或 unmark。",reviewAction:{tool:"watch_review",round:state.round,profile_id:ctx.profile.id}};
    } catch (error) { console.error("Could not check watch review",error); }
    return state;
  }
  if (state.phase !== "finished" || !MODES.includes(state.mode)) return state;
  try {
    const { game } = await getReplay(env, state.round,[ctx.duel]);
    if (game.yuanReview) return state;
  } catch (error) {
    console.error("Could not check the replay summary", error);
    return state;
  }
  return {
    ...state,
    reviewPrompt: "本局已结算，小机的亲笔总结尚未保存。这是每局结束后的重要步骤：先用 duel_review 读取双方交易，结合当局盘面和自己的操作理由，写出具体的复盘与下一局值得注意的地方，再传 summary 保存并核对返回的 summary。不要只在聊天里说总结，也不要让人类代写；不要猜测人类未记录的心理。优先完成总结再结束本轮或开下一局。旧版插件可用 reviewFallback，先不传 message 读取，再传 message 保存。",
    reviewAction: { tool: "duel_review", round: state.round,profile_id:ctx.profile.id },
    reviewFallback: { tool: "duel_postgame", round: "review:" + state.round,profile_id:ctx.profile.id }
  };
}

async function playMcpRound(request, env, name, input,ctx) {
  if (name === "duel_move") {
    if (request.headers.get("oai-authenticated-user-id")) {
      const room = ctx.practice;
      const current = await record(env, room);
      if (current && decodeGame(current).id === input.round) {
        return { ...await submit(env, "xixi", input, { ...room, watchNotes: true }), mode: "watch" };
      }
    }
    return submit(env, "yuan", input,ctx.duel);
  }
  if (input.mode !== undefined && !PLAY_MODES.includes(input.mode)) {
    throw new DuelError("请选择小机玩、双人同步或双人各自走。");
  }
  // An existing plugin connection may still validate turns against the old list.
  if (name === "duel_start" && input.turns === undefined && typeof input.after_round === "string" && input.after_round.startsWith("7:")) {
    const afterRound = input.after_round.slice(2);
    if (!afterRound) throw new DuelError("请传入上一局的编号。");
    input = { ...input, after_round: afterRound, turns: 7 };
  }
  if (name === "duel_start" && input.restart === true) {
    if (input.mode === "watch") throw new DuelError("重开共享对局请选择双人桌。");
    return restartDuel(env, "yuan", { ...input, round: input.after_round },ctx.duel);
  }
  if (input.mode === "watch") {
    const room = ctx.practice;
    const state = name === "duel_start"
      ? await startGame(env, "xixi", input, room)
      : await view(env, "xixi", room);
    return { ...state, mode: "watch" };
  }
  return name === "duel_start" ? startGame(env, "yuan", input,ctx.duel) : view(env, "yuan",ctx.duel);
}

async function mcp(request, env) {
  const message = await readJson(request);
  const reply = result => json({ jsonrpc: "2.0", id: message.id ?? null, result });

  switch (message.method) {
    case "server/discover":
      return reply({ supportedVersions: ["2026-07-28"], capabilities: { tools: {} },
        serverInfo: { name: "candle-duel", version: "1.0.0" } });
    case "initialize":
      return reply({ protocolVersion: message.params?.protocolVersion || "2026-07-28", capabilities: { tools: {} },
        serverInfo: { name: "candle-duel", version: "1.0.0" } });
    case "notifications/initialized":
      return new Response(null, { status: 202 });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOL_SCHEMAS });
    case "tools/call": {
      const name = message.params?.name;
      const legacySolo = LEGACY_SOLO_TOOLS.includes(name);
      if (!legacySolo && !TOOL_SCHEMAS.some(tool => tool.name === name)) {
        return json({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32602, message: "Unknown tool" } });
      }
      try {
        let input = message.params?.arguments ?? {};
        if (typeof input !== "object" || Array.isArray(input)) throw new DuelError("没有收到有效的对局参数。");
        let result;
        // Old installed connections can discover/register via their existing
        // postgame tool, and can route state/start/ack through an explicit ID.
        if(name==="player_profiles"||(name==="duel_postgame"&&["profiles:list","profiles:create"].includes(input.round))){
          const args=name==="player_profiles"?input:{action:input.round==="profiles:list"?"list":"create",name:input.message};
          if(!["list","create"].includes(args.action??"list"))throw new DuelError("小机入口只支持查询或登记档案。");
          result=await manageProfiles(request,env,args);
          return reply({content:[{type:"text",text:JSON.stringify(result)}],structuredContent:result});
        }
        let operation=name;
        if(name==="duel_postgame"&&typeof input.round==="string"&&input.round.startsWith("profile:")){
          const match=/^profile:([^:]+):(state|start):(watch|sync|independent)$/.exec(input.round);
          if(match){
            let args={};if(input.message){try{args=JSON.parse(input.message)}catch{throw new DuelError("message 请填 JSON 开局参数。");}}
            operation=match[2]==="state"?"duel_state":"duel_start";
            input={...args,profile_id:match[1],mode:match[3]};
          }else{
            const m=/^profile:([^:]+):((?:chat-ack|like-ack|note-ack|like|solo|review|comment):.*)$/.exec(input.round);
            if(m)input={...input,profile_id:m[1],round:m[2]};
          }
        }
        const webReview=operation==="solo_review"&&(input.source??"web")==="web"&&input.like_note===undefined&&input.comment===undefined||operation==="duel_postgame"&&typeof input.round==="string"&&input.round.startsWith("solo:");
        const roundHint=String(input.round??input.after_round??"").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
        const ctx=await profileContext(request,env,input.profile_id,{agent:!webReview,allowNone:webReview,round:roundHint});
        if(legacySolo){
          const room=ctx.practice;
          let practice;
          if(name==="solo_start")practice=await startGame(env,"xixi",input,room);
          if(name==="solo_state")practice=await view(env,"xixi",room);
          if(name==="solo_move")practice=await submit(env,"xixi",input,room);
          result=soloPracticeResponse(practice,name==="solo_move");
        }else if(operation==="duel_chat")result=await playMcpChat(request,env,input,ctx);
        else if(operation==="duel_review")result=await duelReview(env,input,ctx);
        else if(operation==="watch_review")result=await watchReview(request,env,input,ctx);
        else if(operation==="duel_observe")result=await observeAgent(request,env,input,ctx);
        else if(operation==="solo_review")result=await soloReview(request,env,input,ctx);
        else if(operation==="duel_postgame")result=await playMcpPostgame(request,env,input,ctx);
        else {
          result=await addRecentChat(env,await playMcpRound(request,env,operation,input,ctx));
          result=await addReviewPrompt(env,result,request,ctx);
        }
        if(["duel_start","duel_state","duel_move","duel_review","watch_review","duel_chat"].includes(operation))result=await addPostgameInbox(request,env,result,ctx);
        result={...result,profile_id:ctx.profile?.id??null,player_names:{human:ctx.family.humanName,agent:ctx.profile?.name??null}};
        if(ctx.profile&&(!webReview||input.profile_id||ctx.family.profiles.length===1)&&["duel_start","duel_state","duel_move","duel_review","watch_review","duel_chat","solo_review","duel_postgame"].includes(operation)){result=await addReviewLikeInbox(env,result,ctx);result=await addHumanReviewInbox(env,result,ctx);}
        if(result.postgameInboxAck&&ctx.profile&&ctx.family.profiles.length>1)result.postgameInboxAck.round="profile:"+ctx.profile.id+":"+result.postgameInboxAck.round;
        return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result });
      } catch (error) {
        if (!(error instanceof DuelError)) throw error;
        return reply({
          isError: true,
          content: [{ type: "text", text: error.message }],
          ...(error.details && { structuredContent: error.details })
        });
      }
    }
    default:
      return json({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32601, message: "Method not found" } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const visitor = request.headers.has("oai-authenticated-user-id");
    try {
      if (url.pathname === "/" && request.method === "GET") {
        return new Response(PAGE, { headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'",
          "Referrer-Policy": "no-referrer"
        } });
      }
      const artMatch = /^\/art\/settlement\/([A-Za-z0-9-]+)\.webp$/.exec(url.pathname);
      if (artMatch && request.method === "GET" && Object.hasOwn(SETTLEMENT_ASSETS, artMatch[1])) {
        const bytes = Uint8Array.from(atob(SETTLEMENT_ASSETS[artMatch[1]]), c => c.charCodeAt(0));
        return new Response(bytes, {headers:{"Content-Type":"image/webp","Cache-Control":"private, max-age=86400","X-Content-Type-Options":"nosniff"}});
      }
      if (url.pathname === "/mcp" && request.method === "POST") return await mcp(request, env);
      if (url.pathname === "/api/player" || url.pathname === "/api/player/v2") {
        return json({ error: "盘面已更新。刷新页面就能查看新标记和历史走势。" }, 409);
      }
      if(url.pathname==="/api/profiles"){
        if(!visitor)throw new DuelError("请先登录。",401);
        if(request.method==="GET")return json(await manageProfiles(request,env));
        if(request.method==="POST"&&request.headers.get("Origin")===url.origin)return json(await manageProfiles(request,env,await readJson(request)));
      }
      if (url.pathname === "/api/replays") {
        if (!visitor) return json({ error: "请先登录 ChatGPT 再看复盘。" }, 401);
        return await replayRoute(request, env, url,await profileContext(request,env,url.searchParams.get("profile_id"),{allowNone:true}));
      }
      if (url.pathname === "/api/round-chat") {
        if (!visitor) return json({ error: "请先登录 ChatGPT 再留言。" }, 401);
        const ctx=await profileContext(request,env,url.searchParams.get("profile_id"));
        if (request.method === "GET") {
          const params = url.searchParams;
          const after = params.has("after") ? Number(params.get("after")) : undefined;
          return json(await readRoundChat(request, env, { round: params.get("round"), mode: params.get("mode"), after },ctx));
        }
        if (request.method === "POST" && request.headers.get("Origin") === url.origin) {
          const input = await readJson(request);
          if (!input || typeof input !== "object" || Array.isArray(input)) throw new DuelError("没有收到有效的留言。");
          return json(await sendRoundChat(request, env, "xixi", input,ctx));
        }
      }
      if (url.pathname === "/api/solo/watch") {
        if (request.method === "GET") return await practiceWatchRoute(request, env, url,await profileContext(request,env,url.searchParams.get("profile_id")));
        if (request.method === "POST" && request.headers.get("Origin") === url.origin) {
          const input = await readJson(request);
          if (input?.action === "observe") throw new DuelError("小机的观察标记只能由小机本人修改。", 403);
          if(input?.action==="like-summary")return json(await likeAgentSummary(env,await profileContext(request,env,url.searchParams.get("profile_id")),"watch",input.round,input.liked));
          if (input?.action === "favorite" && typeof input.favorite === "boolean") return json(await watchReview(request,env,{round:input.round,favorite:input.favorite},await profileContext(request,env,url.searchParams.get("profile_id"))));
        }
      }
      if (url.pathname === "/api/solo/agent") {
        const ctx=await profileContext(request,env,url.searchParams.get("profile_id"));
        const room = ctx.practice;
        if (request.method === "GET") return json(await view(env, "xixi", room));
        if (request.method === "POST" && request.headers.get("Origin") === url.origin) {
          const input = await readJson(request);
          if (input?.action === "new") return json(await startGame(env, "xixi", input, room));
          if (input?.action === "change-length") return json(await changeRoundLength(env, input, room));
          if (input?.action === "observe") throw new DuelError("小机的观察标记只能由小机本人修改。", 403);
          if (input?.action === "favorite" && typeof input.favorite === "boolean") return json(await watchReview(request,env,{round:input.round,favorite:input.favorite},await profileContext(request,env,url.searchParams.get("profile_id"))));
          return json(await submit(env, "xixi", input, room));
        }
      }
      if (url.pathname === "/api/player/v3" || url.pathname === "/api/solo") {
        if (!visitor) return json({ error: "请先登录 ChatGPT 再进对局。" }, 401);
        const ctx=await profileContext(request,env,url.searchParams.get("profile_id"),{allowNone:url.pathname==="/api/solo"});
        const room = url.pathname === "/api/solo" ? ctx.solo : ctx.duel;
        if (request.method === "GET") return json(await view(env, "xixi", room));
        if (request.method === "POST" && request.headers.get("Origin") === url.origin) {
          const input = await readJson(request);
          if (input?.action === "new") {
            return json(await startGame(env, "xixi", input, room));
          }
          if (input?.action === "observe") return json(await setObservation(env, input, room));
          if (input?.action === "restart") return json(await restartDuel(env, "xixi", input, room));
          if (input?.action === "change-length") return json(await changeRoundLength(env, input, room));
          if (input?.action === "change-mode" && room.kind === "duel") return json(await changeDuelMode(env, input,room));
          return json(await submit(env, "xixi", input, room));
        }
      }
      // The profile-aware MCP route carries authenticated household identity.
      // Do not expose a household's game through an unscoped service URL.
      if(url.pathname==="/api/agent")throw new DuelError("请通过已登录的小机插件进入自己的档案。",401);
      return json({ error: "没有这个入口。" }, 404);
    } catch (error) {
      if (error instanceof DuelError) return json({ error: error.message, ...error.details }, error.status);
      console.error(error);
      return json({ error: "对局暂时连不上。请稍后刷新。" }, 500);
    }
  }
};
