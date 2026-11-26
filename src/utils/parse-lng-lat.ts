/**
 * 经纬度文本解析（纯函数，无业务耦合）
 *
 * 支持格式：
 * - 十进制度：116.397 39.909
 * - 度分秒（DMS）：116°23′29″ / 116°23'29" / 116度23分29秒 / 紧凑省分写法 118°413″（= 118°41'3"）
 * - 中文标注：东经/西经/经度、北纬/南纬/纬度（前缀），东/西/南/北（前后缀均可）
 * - 英文标注：lng/lon/long/latitude/lat（前缀），E/W/N/S（前后缀均可）
 * - 分隔符：逗号/空格/分号/制表符/顿号等常见标点
 * - 多行输入逐行解析，一行可含多组「经度 纬度」对
 * - 未标注顺序时按数值范围自动纠正：|值| > 90 视为经度；都 ≤ 90 时用中国范围启发式（lat 8~54、lng 73~135）
 */

export interface ParsedPoint { longitude: number, latitude: number, swapped: boolean }
export interface ParseIssue { line: number, message: string }
export interface ParseResult { points: ParsedPoint[], issues: ParseIssue[] }

// 前缀标注词 → 维度与符号；长词必须排在单字前，否则「东经」会被单字「东」抢先匹配
const LABEL_META: Record<string, { kind: 'lng' | 'lat', sign: number }> = {
  经度: { kind: 'lng', sign: 1 },
  东经: { kind: 'lng', sign: 1 },
  西经: { kind: 'lng', sign: -1 },
  纬度: { kind: 'lat', sign: 1 },
  北纬: { kind: 'lat', sign: 1 },
  南纬: { kind: 'lat', sign: -1 },
  longitude: { kind: 'lng', sign: 1 },
  long: { kind: 'lng', sign: 1 },
  lng: { kind: 'lng', sign: 1 },
  lon: { kind: 'lng', sign: 1 },
  latitude: { kind: 'lat', sign: 1 },
  lat: { kind: 'lat', sign: 1 },
}

// 半球标注（单字/单字母）→ 维度与符号，可作前缀也可作后缀
const HEMI_META: Record<string, { kind: 'lng' | 'lat', sign: number }> = {
  e: { kind: 'lng', sign: 1 },
  w: { kind: 'lng', sign: -1 },
  n: { kind: 'lat', sign: 1 },
  s: { kind: 'lat', sign: -1 },
  东: { kind: 'lng', sign: 1 },
  西: { kind: 'lng', sign: -1 },
  北: { kind: 'lat', sign: 1 },
  南: { kind: 'lat', sign: -1 },
}

const SEC_MARK = '[″"＂“”秒]'
const MIN_MARK = '[′\'＇´分]'
// 度分秒可以写成 35°13'8"；分符号省略时 118°413" 表示 118°41'3"
const BODY_SRC = `[+-]?\\d+(?:\\.\\d+)?(?:[°度](?:\\d+(?:\\.\\d+)?${MIN_MARK}(?:\\d+(?:\\.\\d+)?${SEC_MARK}?)?|\\d+(?:\\.\\d+)?${SEC_MARK}))?`

// 单个坐标值：可选标注前缀 + 数值主体 + 可选半球后缀
// 前缀后的 [\s:：=＝]* 兼容「lng: 116」写法；字母标注前的 lookbehind 防止从英文单词中间截出标注
// 后缀后的 (?![经纬]) 防止「120.38 北纬36.06」里的「北」被当成前一个数值的后缀
const TOKEN_RE = new RegExp(
  `(?<![a-z])(经度|东经|西经|纬度|北纬|南纬|longitude|latitude|long|lng|lon|lat|[ewns东西南北])?[\\s:：=＝]*(${BODY_SRC})(?:\\s*([ewns东西南北])(?![经纬]))?`,
  'gi',
)

const LEFTOVER_WORDS = /坐标|经纬度|位置|大约|约为|[约是为到至和与及跟]/g
const LEFTOVER_EN = /\b(?:and|to|of|coordinates?|coords?)\b/gi
const LEFTOVER_PUNCT = /[\s,，;；、|｜/／\\＼#＃~～·•・_＿:：=＝—–－@＠*＊^＾.。'"“”‘’()（）[\]【】{}「」『』<>《》`\-]+/g

interface CoordToken { kind: 'lng' | 'lat' | null, value: number, start: number, end: number }

// 归一化：全角数字/句点转半角、各类负号统一、NBSP 等转普通空格、去掉度分秒符号旁的空格
function normalize(input: string) {
  return String(input ?? '')
    .replace(/[\uFF10-\uFF19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\uFF0E/g, '.')
    .replace(/(?<!\d)\s*[−－–—](?=\d)/g, '-')
    .replace(/\u2212/g, '-')
    .replace(/[\u00A0\u3000]/g, ' ')
    .replace(/\s+([°度′'＇´分″"＂秒])/g, '$1')
    .replace(/([°度′'＇´分″"＂秒])\s+/g, '$1')
    .trim()
}

// 度分秒 → 十进制度；分/秒越界或非数字返回 NaN
function dmsToDecimal(deg: string, min?: string, sec?: string) {
  const degNum = Number(deg)
  const minNum = min == null || min === '' ? 0 : Number(min)
  const secNum = sec == null || sec === '' ? 0 : Number(sec)
  if (!Number.isFinite(degNum) || !Number.isFinite(minNum) || !Number.isFinite(secNum)) return Number.NaN
  if (minNum < 0 || minNum >= 60 || secNum < 0 || secNum >= 60) return Number.NaN
  const sign = degNum < 0 ? -1 : 1
  return sign * (Math.abs(degNum) + minNum / 60 + secNum / 3600)
}

// 统一保留 8 位小数，避免浮点误差在展示层放大
function roundCoord(value: number) {
  return Math.round((value + Number.EPSILON) * 1e8) / 1e8
}

// 解析数值主体为十进制度，支持十进制与两种度分秒写法（标准、省分紧凑）；无法识别返回 NaN
function parseBody(body: string) {
  const full = body.match(new RegExp(`^([+-]?\\d+(?:\\.\\d+)?)(?:[°度](\\d+(?:\\.\\d+)?)${MIN_MARK}(?:(\\d+(?:\\.\\d+)?)${SEC_MARK}?)?)?$`))
  if (full) return dmsToDecimal(full[1], full[2], full[3])

  const packed = body.match(new RegExp(`^([+-]?\\d+(?:\\.\\d+)?)[°度](\\d+(?:\\.\\d+)?)${SEC_MARK}$`))
  if (!packed) return Number.NaN
  const parts = splitPackedMinSec(packed[2])
  if (!parts) return Number.NaN
  return dmsToDecimal(packed[1], parts[0], parts[1])
}

// 紧凑写法拆分：413 → 41'3、41.5 → 41.5'0；长度不合规则返回 null
function splitPackedMinSec(raw: string): [string, string] | null {
  if (raw.includes('.')) {
    const minutes = Number(raw)
    if (!(minutes >= 0) || minutes >= 60) return null
    return [raw, '0']
  }
  if (!/^\d+$/.test(raw)) return null
  if (raw.length <= 2) return [raw, '0']
  if (raw.length === 3 || raw.length === 4) return [raw.slice(0, 2), raw.slice(2)]
  if (raw.length === 5) return [raw.slice(0, 2), `${raw.slice(2, 4)}.${raw.slice(4)}`]
  return null
}

function metaOf(raw: string) {
  if (!raw) return null
  const key = /[a-z]/i.test(raw) ? raw.toLowerCase() : raw
  return LABEL_META[key] || HEMI_META[key] || null
}

// 合并标注信息：维度冲突视为无法识别；负向标注记住符号
function applyMeta(state: { kind: 'lng' | 'lat' | null, sign: number }, meta: { kind: 'lng' | 'lat', sign: number } | null) {
  if (!meta) return true
  if (state.kind && state.kind !== meta.kind) return false
  state.kind = meta.kind
  if (meta.sign < 0) state.sign = -1
  return true
}

// 扫描一行文本里的全部坐标值；任一数值或标注无法识别则整体判失败（返回 null），避免半解析产出错坐标
function collectTokens(text: string): CoordToken[] | null {
  TOKEN_RE.lastIndex = 0
  const tokens: CoordToken[] = []
  let m: RegExpExecArray | null = TOKEN_RE.exec(text)
  while (m) {
    const state = { kind: null as 'lng' | 'lat' | null, sign: 1 }
    if (!applyMeta(state, metaOf(m[1] ?? ''))) return null

    // 半球后缀后面紧跟字母数字（如 1E5 的 E5）说明不是后缀，去掉以免误判符号，残留交给 leftover 检查
    // 行尾没有下一个字符时按空串判断，否则 RegExp.test(undefined) 会命中 "undefined" 里的字母
    let end = m.index + m[0].length
    if (m[3]) {
      const after = text[end] ?? ''
      if (/[a-z\d.经纬]/i.test(after)) {
        end -= 1
      }
      else if (!applyMeta(state, metaOf(m[3]))) {
        return null
      }
    }

    const value = parseBody(m[2] ?? '')
    if (!Number.isFinite(value)) return null
    tokens.push({
      kind: state.kind,
      value: state.sign < 0 ? -Math.abs(value) : value,
      start: m.index,
      end,
    })
    m = TOKEN_RE.exec(text)
  }
  return tokens
}

// 校验除坐标值以外无其他内容：去掉已知填充词和分隔标点后应为空，防止「116.4, 39.9 附近」这类混入文案被静默解析
function leftoverOk(text: string, tokens: CoordToken[]) {
  let rest = text
  const sorted = [...tokens].sort((a, b) => b.start - a.start)
  sorted.forEach((token) => {
    rest = `${rest.slice(0, token.start)} ${rest.slice(token.end)}`
  })
  rest = rest.replace(LEFTOVER_WORDS, ' ').replace(LEFTOVER_EN, ' ').replace(LEFTOVER_PUNCT, '')
  return rest.length === 0
}

// 按文本顺序配对一组数值：有标注按标注，无标注按范围纠正；范围校验失败记 issue 不产出点
function pushPair(first: CoordToken, second: CoordToken, lineNo: number, points: ParsedPoint[], issues: ParseIssue[]) {
  const emit = (lngTok: CoordToken, latTok: CoordToken) => {
    const longitude = roundCoord(lngTok.value)
    const latitude = roundCoord(latTok.value)
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      issues.push({ line: lineNo, message: '经度需在 -180 ~ 180 之间' })
      return
    }
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      issues.push({ line: lineNo, message: '纬度需在 -90 ~ 90 之间' })
      return
    }
    points.push({ longitude, latitude, swapped: lngTok !== first })
  }

  if (first.kind && second.kind) {
    if (first.kind === second.kind) {
      issues.push({ line: lineNo, message: first.kind === 'lng' ? '两个数值都被识别为经度' : '两个数值都被识别为纬度' })
      return
    }
    emit(first.kind === 'lng' ? first : second, first.kind === 'lng' ? second : first)
    return
  }

  if (first.kind || second.kind) {
    const known = first.kind ? first : second
    const other = first.kind ? second : first
    emit(known.kind === 'lng' ? known : other, known.kind === 'lat' ? known : other)
    return
  }

  const a = Math.abs(first.value)
  const b = Math.abs(second.value)
  const firstIsLng = a > 90 && a <= 180
  const secondIsLng = b > 90 && b <= 180
  if (firstIsLng && secondIsLng) {
    issues.push({ line: lineNo, message: '两个数值都超出纬度范围，无法区分经纬度' })
    return
  }
  if (a > 180 || b > 180) {
    issues.push({ line: lineNo, message: '经度需在 -180 ~ 180 之间' })
    return
  }
  if (secondIsLng) {
    emit(second, first)
    return
  }
  if (firstIsLng) {
    emit(first, second)
    return
  }

  // 两值都 ≤ 90 时用中国范围启发式纠正颠倒；两边都同时落经纬度区间视为歧义，保持原顺序
  const firstCnLng = first.value >= 73 && first.value <= 135
  const firstCnLat = first.value >= 8 && first.value <= 54
  const secondCnLng = second.value >= 73 && second.value <= 135
  const secondCnLat = second.value >= 8 && second.value <= 54
  if (secondCnLng && firstCnLat && !(firstCnLng && secondCnLat)) emit(second, first)
  else emit(first, second)
}

// 解析单行：整体失败记一条 issue，末尾落单数值不影响前面已配对的结果
function parseLine(line: string, lineNo: number, points: ParsedPoint[], issues: ParseIssue[]) {
  if (!line.trim()) return
  const tokens = collectTokens(line)
  if (!tokens) {
    issues.push({ line: lineNo, message: '度分秒或标注无法识别，请检查格式' })
    return
  }
  if (tokens.length === 0) {
    issues.push({ line: lineNo, message: '未识别到经纬度数字' })
    return
  }
  if (!leftoverOk(line, tokens)) {
    issues.push({ line: lineNo, message: '包含无法识别的内容，请只保留经纬度数值' })
    return
  }
  for (let i = 0; i + 1 < tokens.length; i += 2) pushPair(tokens[i], tokens[i + 1], lineNo, points, issues)
  if (tokens.length % 2 !== 0) issues.push({ line: lineNo, message: '末尾有 1 个数值无法配对成经纬度，已跳过' })
}

// 入口：多行文本逐行解析，返回全部点位与按行汇总的问题
export function parseLngLat(text: string): ParseResult {
  const lines = normalize(text).split(/\r?\n/)
  const points: ParsedPoint[] = []
  const issues: ParseIssue[] = []
  lines.forEach((line, index) => parseLine(line, index + 1, points, issues))
  return { points, issues }
}

// 坐标数值转稳定字符串（去掉浮点尾差与 -0）
export function formatCoord(value: number) {
  if (!Number.isFinite(value)) return ''
  const text = String(roundCoord(value))
  return text === '-0' ? '0' : text
}
