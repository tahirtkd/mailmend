---
license: apache-2.0
base_model: google/flan-t5-base
language: en
tags:
  - text2text-generation
  - email
  - writing-assistant
---

# MailMend: rough drafts in, professional emails out

MailMend is a small model that turns quick, rough email drafts (short forms, missing punctuation, a blunt tone) into clear, polite, professional emails.

Many people, especially first-time professionals and non-native English speakers, know *what* they want to say but lose time making it sound right. MailMend does that step in one go.

**Example**

| Draft | MailMend rewrite |
|---|---|
| `hi sir i wont come tomorrow fever. pls manage` | Hi, I would like to request leave tomorrow… (polite leave request with sign-off) |

## How it was built

1. **Dataset.** 896 draft → rewrite pairs across 15 everyday workplace situations: leave requests, deadline extensions, meeting requests, follow-ups, payment reminders, apologies, status updates, information requests, polite declines, thank-you notes, customer complaints, job applications, rescheduling, introductions and issue reports. The drafts imitate how people really type; the rewrites keep every fact (names, dates, amounts) and only fix clarity and tone. The 90-row test split is held out from training.
2. **Model.** `google/flan-t5-base`, fine-tuned for 4 epochs with the input prefix `Rewrite this email to be clear and professional: `.
3. **Release.** Model on Hugging Face, dataset on Kaggle, code on GitHub.

## Use it

```python
from transformers import AutoTokenizer, AutoModelForSeq2SeqLM

repo = "YOUR_HF_USERNAME/mailmend-flan-t5-base"
tok = AutoTokenizer.from_pretrained(repo)
model = AutoModelForSeq2SeqLM.from_pretrained(repo)

draft = "where is the invoice?? need today"
ids = tok("Rewrite this email to be clear and professional: " + draft, return_tensors="pt").input_ids
print(tok.decode(model.generate(ids, max_new_tokens=256, num_beams=4)[0], skip_special_tokens=True))
```

## Files

- `data/make_dataset.js`: builds the dataset (`node data/make_dataset.js`)
- `data/emails_train.csv`, `data/emails_test.csv`: train and test splits
- `train_kaggle.py`: fine-tuning, evaluation and upload script (Kaggle GPU)

## Limitations

- English only, and focused on short workplace emails.
- The dataset is template-based, so very unusual situations may get a generic rewrite.
- Always read the output before sending: the model can drop or alter details.
