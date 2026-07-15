# 流派资料库（glossary）

网页「流派资料」页签列出各流派的攻略文件与外链。

## 线上（MongoDB Atlas）

配置 `MONGODB_URI` 后：

- 资料存入 MongoDB（元数据 + GridFS 文件），**Render 重新部署不会丢失**
- **管理员**可在网页上传 / 删除文件、添加外链、新建 / 删除分类
- 一般访客只能查看与下载
- 仓库里的 `glossary/` 仅在 Atlas 首次为空时作为**种子**导入一次

单文件上限 **10 MB**。

## 本地开发（未配置 Mongo）

未设置 `MONGODB_URI` 时，读写本地文件夹：

```
glossary/
  霖霖/
    治疗存活概率+5%.pdf
  通用/
    百业战：从入门到放弃1.0.docx
  尘尘/
    links.json
```

也可在网页用管理员账号上传 / 删改（需配置 `ADMIN_PASSWORD`）。

## 外链 `links.json`（仅本地种子 / 无 Mongo 时）

```json
{
  "items": [
    {
      "title": "尘尘配装与手法",
      "url": "https://example.com/your-guide"
    }
  ]
}
```

线上请优先用网页「添加外链」，不必再改 git 里的 `links.json`。
