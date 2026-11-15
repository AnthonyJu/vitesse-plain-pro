/**
 * 正则验证
 * 使用时只需要将文件引入
 * 在需要验证的地方使用 regexTest(regex_id, value) 即可。
 *
 * 如果需要在element-ui中使用，可以使用 eleRegexValidate(_rule, value, callback, regex_id)。
 * 例如：
 * ElementUI的自定义校验规则
 * 输入名称时的校验规则：
 * name:[{
 *   required: true,
 *   validator: (rule: any, value: any, callback: any) => { eleRegexValidate(rule, value, callback, 'chinese-Reg') },
 *   trigger: 'blur'
 * }],
 */

type RegexId = 'password-Reg'
  | 'phone-Reg'
  | 'landline-Reg'
  | 'telephone-Reg'
  | 'idCard-Reg'
  | 'email-Reg'
  | 'postalCode-Reg'
  | 'qq-Reg'
  | 'wechat-Reg'
  | 'carNumber-Reg'
  | 'bankCard-Reg'
  | 'socialCreditCode-Reg'
  | 'number-Reg'
  | 'chinese-Reg'
  | 'english-Reg'
  | 'uppercase-Reg'
  | 'lowercase-Reg'
  | 'integer-Reg'
  | 'decimal-Reg'
  | 'float-Reg'
  | 'positiveInteger-Reg'
  | 'positiveDecimal-Reg'
  | 'negativeInteger-Reg'
  | 'negativeDecimal-Reg'
  | 'date-Reg'
  | 'dateTime-Reg'
  | 'url-Reg'
  | 'ip-Reg'
  | 'mac-Reg'
  | 'html-Reg'
  | 'color-Reg'

interface RegexItem {
  name: string
  id: RegexId
  regex: RegExp
  value?: string
  errMsg?: string
}

export const info_regex: RegexItem[] = [
  {
    name: '1.1 密码 (8-12位由数字、字母、特殊字符组成)',
    id: 'password-Reg',
    regex: /^(?=.*[a-z])(?=.*\d)(?=.*[~!@#$%^&*()_+`\-={}:";'<>?,./]).{8,12}$/,
    errMsg: '密码格式不正确, 8-12位由数字、字母、特殊字符组成',
  },
  {
    name: '1.2 手机号',
    id: 'phone-Reg',
    regex: /^1[3-9]\d{9}$/,
    errMsg: '手机号格式不正确',
  },
  // 国内座机电话
  // 1、区号：前面一个0，后面跟2-3位数字 ：0\d{2,3}
  // 2、电话号码：7-8位数字：\d{7,8}
  // 3、分机号：一般都是3-4位数字：\d{3,4}
  // 4、总结起来就是：区号+电话号码+分机号（分机号可有可无）
  // 5、如有空格，空格前后的数字个数之和应该是 8-12 位
  // 6、如有分机号，分机号前面要有 - 符号
  {
    name: '1.3 国内座机号',
    id: 'landline-Reg',
    regex: /^0\d{2,3}-?\d{7,8}$/,
    errMsg: '座机号格式不正确',
  },
  // 是否电话格式(手机和座机)
  {
    name: '1.4 电话格式(手机和座机)',
    id: 'telephone-Reg',
    regex: /^((0\d{2,3}-\d{7,8})|(1[3-9]\d{9}))$/,
    errMsg: '电话格式不正确',
  },
  {
    name: '1.5 身份证号',
    id: 'idCard-Reg',
    regex: /^(\d{15}|\d{17}[\dX])$/i,
    errMsg: '身份证号格式不正确',
  },
  {
    name: '1.6 邮箱',
    id: 'email-Reg',
    regex: /^([\w-])+@([\w-])+(.[\w-])+/,
    errMsg: '邮箱格式不正确',
  },
  {
    name: '1.7 邮政编码',
    id: 'postalCode-Reg',
    regex: /^[1-9]\d{5}$/,
    errMsg: '邮政编码格式不正确',
  },
  {
    name: '1.8 QQ号',
    id: 'qq-Reg',
    regex: /^[1-9]\d{4,10}$/,
    errMsg: 'QQ号格式不正确',
  },
  // 微信官方定义的微信号规则
  // 1、可使用6-20个字母、数字、下划线和减号；
  // 2、必须以字母开头（字母不区分大小写）；
  // 3、不支持设置中文。
  {
    name: '1.9 微信号',
    id: 'wechat-Reg',
    regex: /^[a-z][-\w]{5,19}$/i,
    errMsg: '微信号格式不正确',
  },
  {
    name: '1.10 车牌号',
    id: 'carNumber-Reg',
    regex: /^[\u4E00-\u9FA5][A-Z][A-Z_0-9]{5}$/,
    errMsg: '车牌号格式不正确',
  },
  {
    name: '1.11 银行卡号',
    id: 'bankCard-Reg',
    // 银行卡为 15-19 位数字；旧正则 (\d{14}|\d{18}) 漏掉了 16/17/18 位（16 位信用卡被误判非法）
    regex: /^[1-9]\d{14,18}$/,
    errMsg: '银行卡号格式不正确',
  },
  // https://www.cods.org.cn/c/2018-10-22/702.html
  {
    name: '1.12 统一社会信用代码',
    id: 'socialCreditCode-Reg',
    regex: /^[0-9A-Z]{18}$/,
    errMsg: '统一社会信用代码格式不正确',
  },
]

export const data_regex: RegexItem[] = [
  {
    name: '2.1 数字',
    id: 'number-Reg',
    regex: /^\d+$/,
    errMsg: '请输入数字',
  },
  {
    name: '2.2 中文',
    id: 'chinese-Reg',
    regex: /^[\u4E00-\u9FA5]+$/,
    errMsg: '请输入中文',
  },
  {
    name: '2.3 英文',
    id: 'english-Reg',
    regex: /^[a-z]+$/i,
    errMsg: '请输入英文',
  },
  {
    name: '2.4 大写英文',
    id: 'uppercase-Reg',
    regex: /^[A-Z]+$/,
    errMsg: '请输入大写英文',
  },
  {
    name: '2.5 小写英文',
    id: 'lowercase-Reg',
    regex: /^[a-z]+$/,
    errMsg: '请输入小写英文',
  },
  {
    name: '2.6 整数',
    id: 'integer-Reg',
    regex: /^-?\d+$/,
    errMsg: '请输入整数',
  },
  {
    name: '2.7 小数',
    id: 'decimal-Reg',
    regex: /^-?\d+\.\d+$/,
    errMsg: '请输入小数',
  },
  {
    name: '2.8 浮点数',
    id: 'float-Reg',
    regex: /^(-?\d+)(\.\d+)?$/,
    errMsg: '请输入浮点数',
  },
  {
    name: '2.9 正整数',
    id: 'positiveInteger-Reg',
    regex: /^[1-9]\d*$/,
    errMsg: '请输入正整数',
  },
  {
    name: '2.10 正小数',
    id: 'positiveDecimal-Reg',
    regex: /^[1-9]\d*\.\d*|0\.0*[1-9]\d*$/,
    errMsg: '请输入正小数',
  },
  {
    name: '2.11 负整数',
    id: 'negativeInteger-Reg',
    regex: /^-[1-9]\d*$/,
    errMsg: '请输入负整数',
  },
  {
    name: '2.12 负小数',
    id: 'negativeDecimal-Reg',
    regex: /^-([1-9]\d*\.\d*|0\.0*[1-9]\d*)$/,
    errMsg: '请输入负小数',
  },
]

export const special_regex: RegexItem[] = [
  {
    name: '3.1 日期格式',
    id: 'date-Reg',
    regex: /^\d{4}-\d{1,2}-\d{1,2}$/,
    errMsg: '请输入正确的日期格式',
  },
  {
    name: '3.2 日期时间格式',
    id: 'dateTime-Reg',
    regex: /^\d{4}-\d{1,2}-\d{1,2} \d{1,2}:\d{1,2}$/,
    errMsg: '请输入正确的日期时间格式',
  },
  {
    name: '3.3 URL',
    id: 'url-Reg',
    regex: /^((https|http|ftp|rtsp|mms)?:\/\/)\S+/,
    errMsg: '请输入正确的URL',
  },
  {
    name: '3.4 IP',
    id: 'ip-Reg',
    regex: /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/,
    errMsg: '请输入正确的IP',
  },
  {
    name: '3.5 MAC地址',
    id: 'mac-Reg',
    regex: /^([0-9a-f]{2})(([/\s:-][0-9a-f]{2}){5})$/i,
    errMsg: '请输入正确的MAC地址',
  },
  {
    name: '3.6 HTML标签',
    id: 'html-Reg',
    // 历史遗留正则，嵌套 .* 存在多项式回溯，保持原语义不动，仅豁免 lint
    // eslint-disable-next-line regexp/no-super-linear-backtracking
    regex: /^<(.*)>.*<\/\1>|<(.*) \/>$/,
    errMsg: '请输入正确的HTML标签',
  },
  {
    name: '3.7 16进制颜色',
    id: 'color-Reg',
    regex: /^#?([a-f0-9]{6}|[a-f0-9]{3})$/i,
    errMsg: '请输入正确的16进制颜色',
  },
]

/**
 * 正则验证
 * @param regex_id 正则id
 * @param value 需要验证的值
 * @returns boolean
 */
export function regexTest(regex_id: RegexId, value: string | number): boolean {
  const regex_all = info_regex.concat(data_regex).concat(special_regex)
  return regex_all.find(item => item.id === regex_id)?.regex.test(value.toString()) || false
}

/**
 * 在element-ui中使用的正则验证
 * @param _rule 规则
 * @param value 需要验证的值
 * @param callback 回调函数
 * @param regex_id 正则id
 */
export function eleRegexValidate(
  _rule: string,
  value: string | number,
  callback: (error?: Error) => void,
  regex_id: RegexId,
) {
  const regex_all = info_regex.concat(data_regex).concat(special_regex)
  if (!regexTest(regex_id, value)) {
    callback(new Error(regex_all.find(item => item.id === regex_id)?.errMsg || '格式不正确'))
  }
  else {
    callback()
  }
}
