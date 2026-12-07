import { NotFoundException } from '../core/http-errors';
import { Model } from 'mongoose';
import { PriceList } from '../schemas/price-list.schema';
import { PriceList as SharedPriceList } from '@bharatsales/shared-types';
import { toSafeUpdate } from '../core/query-safety';

export class PriceListsService {
  constructor(private priceListModel: Model<PriceList>) {}

  async findAllByOrgId(organizationId: string): Promise<PriceList[]> {
    return this.priceListModel.find({ organizationId }).exec();
  }

  async create(organizationId: string, data: Omit<SharedPriceList, 'id' | 'organizationId' | 'createdAt' | 'updatedAt'>): Promise<PriceList> {
    delete (data as any).organizationId;
    delete (data as any)._id;
    delete (data as any).createdAt;
    delete (data as any).updatedAt;
    const newPriceList = new this.priceListModel({ ...data, organizationId });
    return newPriceList.save();
  }

  async update(organizationId: string, id: string, data: Partial<SharedPriceList>): Promise<PriceList> {
    delete (data as any).organizationId;
    delete (data as any)._id;
    delete (data as any).createdAt;
    delete (data as any).updatedAt;
    const priceList = await this.priceListModel.findOneAndUpdate(
      { _id: String(id), organizationId },
      { $set: toSafeUpdate(data) },
      { returnDocument: 'after' }
    ).exec();
    if (!priceList) throw new NotFoundException('Price list not found');
    return priceList;
  }

  async remove(organizationId: string, id: string): Promise<{ deleted: boolean }> {
    const priceList = await this.priceListModel.findOneAndDelete({ _id: String(id), organizationId }).exec();
    if (!priceList) throw new NotFoundException('Price list not found');
    return { deleted: true };
  }
}
