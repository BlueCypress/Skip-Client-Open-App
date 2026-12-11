import { BaseEntity, ValidationErrorInfo, ValidationErrorType, type ValidationResult } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { ValidateSkipClientSettingRow } from '@askskip/settings';
import { skipclientSettingEntity } from '../generated/entity_subclasses.js';

/**
 * Checks every `skip_client.Setting` row on save, wherever the save comes from (the Skip Admin Settings page,
 * MJ Explorer's generic form, or a script): the key must be a known setting written exactly as defined, and the
 * value must be valid for it. The database only checks `dataSharingLevel`; this covers the rest.
 */
@RegisterClass(BaseEntity, 'Skip Client: Settings')
export class SkipClientSettingEntityExtended extends skipclientSettingEntity {
    public override Validate(): ValidationResult {
        const result = super.Validate();
        const error = ValidateSkipClientSettingRow(this.Key, this.Value);
        if (error) {
            result.Success = false;
            result.Errors.push(new ValidationErrorInfo('Value', error, this.Value, ValidationErrorType.Failure));
        }
        return result;
    }
}
