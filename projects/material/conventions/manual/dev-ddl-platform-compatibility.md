# 数据库 DDL 平台兼容规则（MySQL 示例）

> 本文以 MySQL/类 MySQL 为示例；其他数据库按目标平台规则调整。

## 定位

本文件约束后端建表和变更表时的 DDL 写法，避免把数据库引擎、字符集或排序规则硬编码到迁移脚本，导致 SQL 平台审核不通过或不同环境结构不一致。

适用于 MySQL / 类 MySQL 数据库的建表、改表和迁移脚本。

## 1. 默认不写 ENGINE / CHARSET / COLLATE

新建表默认使用目标库的默认存储引擎、字符集和排序规则，不在 DDL 中显式声明：

```sql
CREATE TABLE `example_table` (
    ...
) COMMENT='示例表';
```

不要默认写：

```sql
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='示例表';
```

原因：

- 生产 SQL 平台可能不允许显式指定引擎、字符集或排序规则。
- 平台可能只允许白名单内的排序规则，`utf8mb4_unicode_ci` 等值可能被拒绝。
- 目标库默认值由 DBA / 发布平台统一管理，硬编码容易让不同环境结构不一致。
- 应用代码不应依赖具体引擎或字符集；字段长度按字符计数，不按字节。

## 2. 例外

只有同时满足以下条件时才显式指定：

- 平台明确要求；或
- 目标库默认值确实不满足业务需求，且已确认影响范围。

例外必须在迁移脚本或发布说明中写明：

- 为什么必须指定
- 目标库默认值是什么
- 影响哪些环境和表
- 回滚或修正方式

不得为了“看起来完整”而复制其他项目的 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`。

## 3. 平台关键字与标识符

- 避免使用 MySQL 关键字作为列名或索引名；无法避免时优先换语义名，而不是依赖不同引用符绕过平台审核。
- 示例：状态列使用 `make_status`，不要使用 `status`。
- Java 字段与数据库列名不一致时，使用明确的 ORM 映射（如 `@TableField("make_status")`），不要改业务字段语义。

## 4. 执行后核验

建表或改表后确认实际结构：

```sql
SHOW CREATE TABLE `example_table`;
SELECT ENGINE, TABLE_COLLATION
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name = 'example_table';
```

确认实际引擎和字符集符合目标库规范。若实际值不符合规范，按 DBA / 平台流程处理，不要通过在 DDL 中硬编码来绕过平台审核。

## 5. 反例

| 反例 | 问题 |
| --- | --- |
| 每个建表语句都写 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4` | 平台可能禁止显式指定，且不同环境默认值不一致 |
| 写 `COLLATE=utf8mb4_unicode_ci` | 排序规则可能不在平台白名单内 |
| 用 `status` 作为列名 | MySQL 关键字，SQL 平台审核可能拒绝 |
| Java 字段依赖列名恰好等于属性名 | 列名调整后代码无法映射；应使用明确 ORM 映射 |
