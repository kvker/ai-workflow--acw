# 单元测试模板与示例

本文件承载 `dev-test-generation` 的 BaseTest、测试类结构、测试数据、断言、依赖注入和测试用例清单模板。生成测试代码时按本文件展开，不把大段代码模板复制回 `SKILL.md`。

## BaseTest 基类


**路径**: `{MODULE}-interfaces/src/test/java/{BASE_PACKAGE}/test/BaseTest.java`

**生成规则**: 
- 生成测试代码前，先检查 BaseTest.java 是否存在
- 如果不存在，先创建 BaseTest.java
- 如果已存在，跳过创建

```java
package {BASE_PACKAGE}.test;

import {BASE_PACKAGE}.interfaces.Application;
import org.junit.runner.RunWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.junit4.SpringRunner;

/**
 * 测试基类 - 所有测试类必须继承
 */
@RunWith(SpringRunner.class)
@SpringBootTest(classes = Application.class)
public class BaseTest {

}
```

**变量说明**:
- `{MODULE}`: finance 或 sale（注意 sale 项目的 interfaces 模块名为 sale-platform-interfaces）
- `{BASE_PACKAGE}`: com.example.app 或 com.example.other（路径中 `.` 替换为 `/`）

**继承规范**：
```java
// 正确 ✅
public class InvoiceServiceTest extends BaseTest {
    
    @Test
    public void test_add_success() {
        // 测试代码
    }
}

// 错误 ❌ - 不继承 BaseTest
public class InvoiceServiceTest {
}

// 错误 ❌ - 测试方法没有 @Test 注解
public class InvoiceServiceTest extends BaseTest {
    
    public void test_add_success() {  // 缺少 @Test
        // 测试代码
    }
}
```

---

## 测试类结构模板


### Service 层测试模板

```java
package {BASE_PACKAGE}.test.invoice;

import {BASE_PACKAGE}.core.invoice.InvoiceService;
import {BASE_PACKAGE}.core.invoice.bo.InvoiceBO;
import {BASE_PACKAGE}.dao.invoice.InvoiceDao;
import {BASE_PACKAGE}.interfaces.controller.invoice.vo.req.InvoiceCreateReqVO;
import {BASE_PACKAGE}.test.BaseTest;
import org.junit.Test;

import javax.annotation.Resource;

import static org.junit.Assert.*;

/**
 * InvoiceService 单元测试
 */
public class InvoiceServiceTest extends BaseTest {

    @Resource
    private InvoiceService invoiceService;

    @Resource
    private InvoiceDao invoiceDao;

    // ==================== 新增测试 ====================

    @Test
    public void test_add_success() {
        // Given
        InvoiceCreateReqVO reqVO = buildCreateReqVO();

        // When
        int result = invoiceService.add(reqVO);

        // Then
        assertEquals(1, result);
    }

    @Test
    public void test_add_duplicateInvoiceNo_throwBizException() {
        // Given
        InvoiceCreateReqVO reqVO = buildCreateReqVO();
        // 先插入一条数据
        invoiceService.add(reqVO);

        // When & Then
        try {
            invoiceService.add(reqVO);
            fail("应该抛出业务异常");
        } catch (Exception e) {
            assertTrue(e.getMessage().contains("已存在"));
        }
    }

    // ==================== 查询测试 ====================

    @Test
    public void test_detail_success() {
        // Given
        InvoiceCreateReqVO reqVO = buildCreateReqVO();
        invoiceService.add(reqVO);
        Long id = 1L;

        // When
        InvoiceBO result = invoiceService.detail(id);

        // Then
        assertNotNull(result);
    }

    @Test
    public void test_detail_idNotExist_returnNull() {
        // Given
        Long id = 999L;

        // When
        InvoiceBO result = invoiceService.detail(id);

        // Then
        assertNull(result);
    }

    // ==================== 测试数据构建方法 ====================

    private InvoiceCreateReqVO buildCreateReqVO() {
        InvoiceCreateReqVO reqVO = new InvoiceCreateReqVO();
        reqVO.setInvoiceNo("INV202401010001");
        reqVO.setAmount(10000L);
        reqVO.setInvoiceType(1);
        return reqVO;
    }
}
```

---

## 测试数据管理


### 方式一：测试方法内构建（简单场景）

```java
private InvoiceCreateReqVO buildCreateReqVO() {
    InvoiceCreateReqVO reqVO = new InvoiceCreateReqVO();
    reqVO.setInvoiceNo("INV202401010001");
    reqVO.setAmount(10000L);
    return reqVO;
}
```

### 方式二：Fixture 工厂类（复杂场景）

```java
/**
 * 发票测试数据工厂
 */
public class InvoiceFixture {

    /**
     * 构建默认的创建请求
     */
    public static InvoiceCreateReqVO createReqVO() {
        InvoiceCreateReqVO reqVO = new InvoiceCreateReqVO();
        reqVO.setInvoiceNo("INV202401010001");
        reqVO.setAmount(10000L);
        reqVO.setInvoiceType(1);
        reqVO.setBuyerName("测试公司");
        reqVO.setBuyerTaxNo("91110000MA00XXXXX");
        return reqVO;
    }

    /**
     * 构建指定金额的创建请求
     */
    public static InvoiceCreateReqVO createReqVO(Long amount) {
        InvoiceCreateReqVO reqVO = createReqVO();
        reqVO.setAmount(amount);
        return reqVO;
    }

    /**
     * 构建默认的 DO 对象
     */
    public static InvoiceDO invoiceDO() {
        InvoiceDO invoiceDO = new InvoiceDO();
        invoiceDO.setId(1L);
        invoiceDO.setInvoiceNo("INV202401010001");
        invoiceDO.setAmount(10000L);
        invoiceDO.setInvoiceType(1);
        invoiceDO.setApplyStatus(0);
        return invoiceDO;
    }
}
```

---

## 断言规范


### JUnit 4 断言（推荐）

```java
import static org.junit.Assert.*;

// 基础断言
assertEquals(expected, actual);
assertNotNull(result);
assertNull(result);
assertTrue(condition);
assertFalse(condition);

// 异常断言
@Test(expected = BizException.class)
public void test_add_throwException() {
    service.add(invalidReqVO);
}

// 或使用 try-catch 方式验证异常消息
@Test
public void test_add_throwException() {
    try {
        service.add(invalidReqVO);
        fail("应该抛出业务异常");
    } catch (BizException e) {
        assertEquals("发票编号已存在", e.getMessage());
    }
}

// 集合断言
assertEquals(3, list.size());
assertTrue(list.isEmpty());
```

### AssertJ 断言（可选，更流畅）

```java
import static org.assertj.core.api.Assertions.*;

// 基础断言
assertThat(result).isNotNull();
assertThat(result.getId()).isEqualTo(1L);

// 集合断言
assertThat(list).hasSize(3);
assertThat(list).isEmpty();
assertThat(list).contains(item1, item2);

// 异常断言
assertThatThrownBy(() -> service.add(reqVO))
    .isInstanceOf(BizException.class)
    .hasMessage("发票编号已存在");
```

---

## 依赖注入规范


### 使用 @Resource 注入（强制）

```java
public class InvoiceServiceTest extends BaseTest {

    @Resource
    private InvoiceService invoiceService;

    @Resource
    private InvoiceDao invoiceDao;

    @Resource
    private InvoiceBaseService invoiceBaseService;
}
```

### 注入注意事项

| 规则 | 说明 |
|------|------|
| 使用 @Resource | 由 Spring 容器注入真实 Bean（禁止使用 @Autowired） |
| 测试真实逻辑 | 集成测试，验证完整业务流程 |
| 数据准备 | 测试前准备必要的数据库数据 |
| 数据清理 | 测试后清理测试数据（可选） |

---

## 测试用例设计模板


### 生成测试前，先列出测试用例清单

```markdown

## {类名} 测试用例清单


### {方法名} 方法

| 用例编号 | 场景描述 | 输入 | 预期结果 | 优先级 |
|----------|----------|------|----------|--------|
| TC-001 | 正常新增 | 有效参数 | 返回 1 | P0 |
| TC-002 | 发票编号重复 | 已存在的编号 | 抛出 BizException | P0 |
| TC-003 | 金额超过上限 | amount=100000001 | 抛出 BizException | P1 |
| TC-004 | 必填参数为空 | invoiceNo=null | 抛出异常 | P0 |
```

---
