# 流派资料库（glossary）

按流派分子文件夹放攻略。网页「流派资料」页签会自动列出。

## 本地文件（PDF / Word / 图片）

```
glossary/
  霖霖/
    治疗存活概率+5%.pdf
  通用/
    百业战：从入门到放弃1.0.docx
```

支持：`.pdf` `.docx` `.doc` `.png` `.jpg` `.webp` `.gif` `.txt` `.md`  
标题默认用文件名（去掉扩展名）。新建文件夹并放入文件后，在网页点「刷新」即可；也可在 **流派资料** 页用「新建分类」创建空文件夹。

## 外链（适合 尘尘 等）

在流派文件夹里加 `links.json`：

```
glossary/
  尘尘/
    links.json
```

`links.json` 示例：

```json
{
  "items": [
    {
      "title": "尘尘配装与手法",
      "url": "https://example.com/your-guide"
    },
    {
      "title": "视频教学",
      "url": "https://www.youtube.com/watch?v=..."
    }
  ]
}
```

同一文件夹可以同时有 PDF 和 `links.json`。

改完后在网页点「刷新」，或重新打开「流派资料」页签即可。
