function createPercentFormatter(fractionDigits: number) {
  return new Intl.NumberFormat('zh-CN', {
    style: 'percent',
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits,
  })
}

const twoDecimals = createPercentFormatter(2)
const oneDecimal = createPercentFormatter(1)

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function percent(ratio: string) {
  return twoDecimals.format(Number(ratio))
}

export function percentOneDecimal(ratio: string) {
  return oneDecimal.format(Number(ratio))
}

export function timeLabel(value: string) {
  return timeFormatter.format(new Date(value))
}
