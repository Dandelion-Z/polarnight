/**
 * 通讯录分组：英文按 A-Z、中文按拼音首字母、数字与符号归入 #。
 *
 * 与平台无关：只用标准库的 ICU 能力（`Intl.Collator` 的拼音排序），
 * 不依赖拼音词典或 DOM，桌面端与移动端可以复用同一份分组结果。
 *
 * 移动端兼容性：Hermes 是可选编译 ICU 数据的，`Intl.Collator` 可能不存在，
 * 或存在但不支持 `-u-co-pinyin` 扩展（此时只是按码位排序，拼音分组会失真）。
 * 因此这里延迟创建并缓存 Collator：拿不到时中文统一降级到 `#`，
 * 英文、数字与符号的分组结果保持不变，绝不因为缺 Intl 抛异常。
 *
 * 已知限制：多音字按 ICU 的默认读音归组（例如姓氏「曾」按 céng 归到 C，
 * 「单」按 dān 归到 D），与专门的姓氏词典可能不同。
 */

let cachedPinyinCollator: Intl.Collator | null | undefined

/** 懒加载拼音 Collator；运行时没有可用 ICU 时返回 null（已缓存，避免重复探测） */
function getPinyinCollator(): Intl.Collator | null {
  if (cachedPinyinCollator !== undefined) {
    return cachedPinyinCollator
  }

  try {
    if (typeof Intl === 'undefined' || typeof Intl.Collator !== 'function') {
      cachedPinyinCollator = null
    } else {
      cachedPinyinCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin')
    }
  } catch {
    cachedPinyinCollator = null
  }

  return cachedPinyinCollator
}

/** 每个字母分组的拼音下界字符：字符排序 >= 该边界字即属于该字母 */
const LETTER_BOUNDARIES: ReadonlyArray<readonly [string, string]> = [
  ['八', 'B'],
  ['擦', 'C'],
  ['搭', 'D'],
  ['蛾', 'E'],
  ['发', 'F'],
  ['噶', 'G'],
  ['哈', 'H'],
  ['击', 'J'],
  ['喀', 'K'],
  ['拉', 'L'],
  ['妈', 'M'],
  ['拿', 'N'],
  ['哦', 'O'],
  ['啪', 'P'],
  ['期', 'Q'],
  ['然', 'R'],
  ['撒', 'S'],
  ['塌', 'T'],
  ['挖', 'W'],
  ['昔', 'X'],
  ['压', 'Y'],
  ['匝', 'Z']
]

const ASCII_LETTER = /^[A-Za-z]$/
const CJK_CHAR = /^[\u3400-\u4dbf\u4e00-\u9fff]$/

/** 取昵称的排序首字母；数字、符号与无法归类的名称返回 '#' */
export function getGroupLetter(name: string): string {
  const first = Array.from(name.trim())[0]

  if (!first) {
    return '#'
  }

  if (ASCII_LETTER.test(first)) {
    return first.toUpperCase()
  }

  if (!CJK_CHAR.test(first)) {
    return '#'
  }

  const collator = getPinyinCollator()

  if (!collator) {
    // 没有可用的拼音排序能力时无法判断首字母，降级到其他类别
    return '#'
  }

  try {
    for (let index = LETTER_BOUNDARIES.length - 1; index >= 0; index -= 1) {
      const boundary = LETTER_BOUNDARIES[index]

      if (boundary && collator.compare(first, boundary[0]) >= 0) {
        return boundary[1]
      }
    }
  } catch {
    return '#'
  }

  // 排在「八」(ba) 之前的只能是 a 开头的拼音（如 阿、爱、安）
  return 'A'
}

export type ContactGroup<T> = {
  letter: string
  items: T[]
}

function compareNames(left: string, right: string): number {
  const collator = getPinyinCollator()

  if (!collator) {
    return left.localeCompare(right)
  }

  try {
    return collator.compare(left, right)
  } catch {
    return left.localeCompare(right)
  }
}

/**
 * 按字母分组并排序。
 * - 分组顺序：A-Z 在前，# 在最后；
 * - 组内顺序：英文按字母、中文按拼音排序，同音再按原字符串兜底保证稳定。
 *
 * 使用泛型是为了让桌面端（好友列表）与移动端（联系人列表）共用同一实现，
 * 调用方通过 `getName` 决定取哪个字段参与分组与排序。
 */
export function groupContacts<T>(
  items: readonly T[],
  getName: (item: T) => string
): ContactGroup<T>[] {
  const buckets = new Map<string, T[]>()

  for (const item of items) {
    const letter = getGroupLetter(getName(item))
    const bucket = buckets.get(letter)

    if (bucket) {
      bucket.push(item)
    } else {
      buckets.set(letter, [item])
    }
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => {
      if (left === right) {
        return 0
      }

      if (left === '#') {
        return 1
      }

      if (right === '#') {
        return -1
      }

      return left < right ? -1 : 1
    })
    .map(([letter, groupItems]) => ({
      letter,
      items: groupItems.sort((left, right) => {
        const compared = compareNames(getName(left), getName(right))
        return compared !== 0 ? compared : getName(left).localeCompare(getName(right))
      })
    }))
}
