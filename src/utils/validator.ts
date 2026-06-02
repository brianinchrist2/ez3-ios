interface ValidationError {
  success: false
  errCode: 'MISSING_PARAMS'
  errMsg: string
}

const validate = {
  string(value: unknown, fieldName: string, maxLength = 500): string | null {
    if (value === undefined || value === null) return `${fieldName} is required`
    if (typeof value !== 'string') return `${fieldName} must be a string`
    const trimmed = value.trim()
    if (trimmed.length === 0) return `${fieldName} cannot be empty`
    if (trimmed.length > maxLength) return `${fieldName} exceeds max length (${maxLength})`
    return null
  },

  optionalString(value: unknown, fieldName: string, maxLength = 500): string | null {
    if (value === undefined || value === null || value === '') return null
    return validate.string(value, fieldName, maxLength)
  },

  id(value: unknown, fieldName = 'id'): string | null {
    return validate.string(value, fieldName, 64)
  },

  array(value: unknown, fieldName: string, maxItems = 100): string | null {
    if (!value) return `${fieldName} is required`
    if (!Array.isArray(value)) return `${fieldName} must be an array`
    if (value.length > maxItems) return `${fieldName} exceeds max items (${maxItems})`
    return null
  },

  check(...results: Array<string | null>): ValidationError | null {
    for (const r of results) {
      if (r) return { success: false, errCode: 'MISSING_PARAMS', errMsg: r }
    }
    return null
  },
}

export default validate
