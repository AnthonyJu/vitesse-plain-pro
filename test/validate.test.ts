import { describe, expect, it, vi } from 'vitest'
import { data_regex, eleRegexValidate, info_regex, regexTest, special_regex } from '@/utils/validate'

/**
 * 正则契约测试：锁死 src/utils/validate.ts 中各校验规则的对外语义。
 * 2026-11-15 对 idCard / postalCode / wechat 三条正则做过收紧（语义不变或按注释文档收紧），
 * 本文件用于防止后续修改悄悄改变规则行为。
 */
describe('validate 正则契约', () => {
  describe('info_regex', () => {
    it('password-Reg：8-12 位，必须含小写字母、数字、特殊字符', () => {
      expect(regexTest('password-Reg', 'abcdefg1!')).toBe(true)
      expect(regexTest('password-Reg', 'ABCDEFG1!')).toBe(false) // 缺小写字母
      expect(regexTest('password-Reg', 'abcdefg1')).toBe(false) // 缺特殊字符
      expect(regexTest('password-Reg', 'abc1!')).toBe(false) // 少于 8 位
      expect(regexTest('password-Reg', 'abcdefg1!@#$%^')).toBe(false) // 超过 12 位
    })

    it('phone-Reg：1 开头的 11 位手机号', () => {
      expect(regexTest('phone-Reg', '13800138000')).toBe(true)
      expect(regexTest('phone-Reg', '12800138000')).toBe(false)
      expect(regexTest('phone-Reg', '1380013800')).toBe(false)
    })

    it('telephone-Reg：手机号或座机号', () => {
      expect(regexTest('telephone-Reg', '13800138000')).toBe(true)
      expect(regexTest('telephone-Reg', '0571-88888888')).toBe(true)
      expect(regexTest('telephone-Reg', '123456')).toBe(false)
    })

    it('idCard-Reg：15 位 / 18 位 / 17 位+X（不分大小写）', () => {
      expect(regexTest('idCard-Reg', '123456789012345')).toBe(true)
      expect(regexTest('idCard-Reg', '123456789012345678')).toBe(true)
      expect(regexTest('idCard-Reg', '12345678901234567X')).toBe(true)
      expect(regexTest('idCard-Reg', '12345678901234567x')).toBe(true)
      expect(regexTest('idCard-Reg', '12345678901234')).toBe(false)
      expect(regexTest('idCard-Reg', '1234567890123456789')).toBe(false)
    })

    it('email-Reg：基础邮箱格式', () => {
      expect(regexTest('email-Reg', 'user-name@mail-domain.com')).toBe(true)
      expect(regexTest('email-Reg', 'a@b.c')).toBe(true)
      expect(regexTest('email-Reg', 'a@b')).toBe(false)
    })

    it('postalCode-Reg：6 位数字且首位非 0', () => {
      expect(regexTest('postalCode-Reg', '100000')).toBe(true)
      expect(regexTest('postalCode-Reg', '010000')).toBe(false)
      expect(regexTest('postalCode-Reg', '10000')).toBe(false)
      expect(regexTest('postalCode-Reg', '1000000')).toBe(false)
    })

    it('qq-Reg：5-11 位数字，首位非 0', () => {
      expect(regexTest('qq-Reg', '12345')).toBe(true)
      expect(regexTest('qq-Reg', '12345678901')).toBe(true)
      expect(regexTest('qq-Reg', '012345')).toBe(false)
      expect(regexTest('qq-Reg', '123456789012')).toBe(false)
    })

    it('wechat-Reg：字母开头的 6-20 位字母/数字/下划线/减号', () => {
      expect(regexTest('wechat-Reg', 'abcdef')).toBe(true)
      expect(regexTest('wechat-Reg', 'a-b_c9z')).toBe(true)
      expect(regexTest('wechat-Reg', 'abcdefghij1234567890')).toBe(true) // 20 位
      expect(regexTest('wechat-Reg', 'abcde')).toBe(false) // 少于 6 位
      expect(regexTest('wechat-Reg', '1abcdef')).toBe(false) // 非字母开头
      expect(regexTest('wechat-Reg', 'abcdefghij12345678901')).toBe(false) // 21 位
    })

    it('carNumber-Reg：中文省简称 + 字母 + 5 位字母数字', () => {
      expect(regexTest('carNumber-Reg', '京A12345')).toBe(true)
      expect(regexTest('carNumber-Reg', 'AB12345')).toBe(false)
    })

    it('bankCard-Reg：15-19 位数字，首位非 0', () => {
      expect(regexTest('bankCard-Reg', '622202123456789')).toBe(true) // 15 位
      expect(regexTest('bankCard-Reg', '6222021234567890')).toBe(true) // 16 位信用卡
      expect(regexTest('bankCard-Reg', '62220212345678901')).toBe(true) // 17 位
      expect(regexTest('bankCard-Reg', '622202123456789012')).toBe(true) // 18 位
      expect(regexTest('bankCard-Reg', '6222021234567890123')).toBe(true) // 19 位借记卡
      expect(regexTest('bankCard-Reg', '62220212345678')).toBe(false) // 14 位
      expect(regexTest('bankCard-Reg', '022202123456789')).toBe(false) // 首位 0
    })
  })

  describe('data_regex', () => {
    it('number-Reg：纯数字', () => {
      expect(regexTest('number-Reg', '123')).toBe(true)
      expect(regexTest('number-Reg', '12.3')).toBe(false)
    })

    it('integer-Reg：可带负号的整数', () => {
      expect(regexTest('integer-Reg', '-123')).toBe(true)
      expect(regexTest('integer-Reg', '1.5')).toBe(false)
    })

    it('positiveInteger-Reg：正整数（0 不算）', () => {
      expect(regexTest('positiveInteger-Reg', '123')).toBe(true)
      expect(regexTest('positiveInteger-Reg', '0')).toBe(false)
      expect(regexTest('positiveInteger-Reg', '0123')).toBe(false)
    })

    it('float-Reg：可带负号的浮点数（整数也算）', () => {
      expect(regexTest('float-Reg', '-1.5')).toBe(true)
      expect(regexTest('float-Reg', '1.5')).toBe(true)
      expect(regexTest('float-Reg', '1')).toBe(true)
      expect(regexTest('float-Reg', '1.')).toBe(false)
    })
  })

  describe('special_regex', () => {
    it('date-Reg：yyyy-M-d 或 yyyy-MM-dd', () => {
      expect(regexTest('date-Reg', '2024-01-01')).toBe(true)
      expect(regexTest('date-Reg', '2024-1-1')).toBe(true)
      expect(regexTest('date-Reg', '2024/01/01')).toBe(false)
    })

    it('url-Reg：协议开头的 URL', () => {
      expect(regexTest('url-Reg', 'https://example.com')).toBe(true)
      expect(regexTest('url-Reg', 'example.com')).toBe(false)
    })

    it('html-Reg：成对标签或自闭合标签', () => {
      expect(regexTest('html-Reg', '<b>x</b>')).toBe(true)
      expect(regexTest('html-Reg', '<img />')).toBe(true)
      expect(regexTest('html-Reg', 'plain text')).toBe(false)
    })

    it('color-Reg：16 进制颜色（# 可选）', () => {
      expect(regexTest('color-Reg', '#fff')).toBe(true)
      expect(regexTest('color-Reg', '#ffffff')).toBe(true)
      expect(regexTest('color-Reg', 'fff')).toBe(true)
      expect(regexTest('color-Reg', '#gggggg')).toBe(false)
    })
  })

  describe('regexTest 分发器', () => {
    it('支持数字入参（自动转字符串）', () => {
      expect(regexTest('phone-Reg', 13800138000)).toBe(true)
    })

    it('非法 id 返回 false', () => {
      expect(regexTest('not-exist' as any, 'anything')).toBe(false)
    })
  })

  describe('eleRegexValidate（Element 表单校验适配层）', () => {
    it('校验通过时只回调一次且不传错误', () => {
      const callback = vi.fn()
      eleRegexValidate('rule', '13800138000', callback, 'phone-Reg')
      expect(callback).toHaveBeenCalledTimes(1)
      expect(callback).toHaveBeenCalledWith()
    })

    it('校验失败时回调 Error，错误信息与规则的 errMsg 一致', () => {
      const callback = vi.fn()
      eleRegexValidate('rule', '123', callback, 'phone-Reg')
      expect(callback).toHaveBeenCalledTimes(1)
      const err = callback.mock.calls[0][0] as Error
      expect(err).toBeInstanceOf(Error)
      expect(err.message).toBe('手机号格式不正确')
    })
  })

  describe('正则清单完整性', () => {
    it('三条清单的 id 均可通过 regexTest 分发且互不冲突', () => {
      const ids = [...info_regex, ...data_regex, ...special_regex].map(item => item.id)
      expect(new Set(ids).size).toBe(ids.length) // id 无重复
      ids.forEach((id) => {
        expect(regexTest(id, 'test-value')).toBeDefined()
      })
    })
  })
})
